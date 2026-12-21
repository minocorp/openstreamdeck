import CryptoKit
import Foundation
import Network
import Synchronization

enum ConnectionError: Error {
    case unreachable
    case unexpectedMessage
}

/// A WebSocket to a desktop, pinned to its certificate.
///
/// It uses Network.framework, not URLSession. URLSession applies App Transport Security, which checks the
/// desktop's self-signed certificate against the system's trusted roots whenever the address is not on the
/// local network, such as a Tailscale address, and refuses it even after the fingerprint matched.
final class DeckConnection: Sendable {
    static let subprotocol = "deck.v2"
    private static let maximumMessageSize = 32 << 20
    private static let handshakeTimeout = Duration.seconds(5)

    private let connection: NWConnection
    private let queue: DispatchQueue

    private init(connection: NWConnection, queue: DispatchQueue) {
        self.connection = connection
        self.queue = queue
    }

    static func open(_ computer: Computer) async throws -> DeckConnection {
        try await withThrowingTaskGroup(of: Result<DeckConnection, any Error>.self) { group in
            for address in computer.addresses {
                guard let url = URL(string: "wss://\(address):\(computer.port)/") else { continue }
                group.addTask {
                    do {
                        return .success(try await handshake(url, fingerprint: computer.fingerprint))
                    } catch {
                        return .failure(error)
                    }
                }
            }
            var failure: any Error = ConnectionError.unreachable
            while let result = try await group.next() {
                switch result {
                case .success(let connection):
                    group.cancelAll()
                    while let late = try await group.next() {
                        if case .success(let extra) = late { extra.close() }
                    }
                    return connection
                case .failure(let error as DeckSession.Failure):
                    failure = error
                case .failure:
                    continue
                }
            }
            try Task.checkCancellation()
            throw failure
        }
    }

    private static func handshake(_ url: URL, fingerprint: Data) async throws -> DeckConnection {
        let queue = DispatchQueue(label: "DeckConnection")
        let connection = NWConnection(to: .url(url), using: parameters(fingerprint: fingerprint, queue: queue))
        let timer = Task {
            try await Task.sleep(for: handshakeTimeout)
            connection.cancel()
        }
        defer { timer.cancel() }
        do {
            try await withTaskCancellationHandler {
                try await ready(connection, queue: queue)
            } onCancel: {
                connection.cancel()
            }
        } catch {
            connection.cancel()
            throw error
        }
        let metadata = connection.metadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata
        guard metadata?.selectedSubprotocol == subprotocol else {
            connection.cancel()
            throw DeckSession.Failure.incompatible
        }
        return DeckConnection(connection: connection, queue: queue)
    }

    private static func parameters(fingerprint: Data, queue: DispatchQueue) -> NWParameters {
        let tls = NWProtocolTLS.Options()
        sec_protocol_options_add_tls_application_protocol(tls.securityProtocolOptions, "http/1.1")
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, trust, complete in
            let chain = SecTrustCopyCertificateChain(sec_trust_copy_ref(trust).takeRetainedValue()) as? [SecCertificate]
            complete(chain?.first.map { Data(SHA256.hash(data: SecCertificateCopyData($0) as Data)) == fingerprint } ?? false)
        }, queue)
        let websocket = NWProtocolWebSocket.Options()
        websocket.setSubprotocols([subprotocol])
        websocket.maximumMessageSize = maximumMessageSize
        websocket.autoReplyPing = true
        let parameters = NWParameters(tls: tls)
        parameters.defaultProtocolStack.applicationProtocols.insert(websocket, at: 0)
        return parameters
    }

    /// Waits until the WebSocket is open. Any other outcome, including a refused upgrade, counts as unreachable.
    private static func ready(_ connection: NWConnection, queue: DispatchQueue) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            let once = Once(continuation)
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    once.resume(with: .success(()))
                case .waiting, .failed, .cancelled:
                    once.resume(with: .failure(ConnectionError.unreachable))
                default:
                    break
                }
            }
            connection.start(queue: queue)
            // A task cancelled before the connection started has nothing yet for its cancellation handler to stop.
            if Task.isCancelled { connection.cancel() }
        }
    }

    func send(_ message: DeckPhoneMessage) async throws {
        let data = try message.serializedData()
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            connection.send(content: data, contentContext: Self.context(.binary), isComplete: true, completion: .contentProcessed { error in
                continuation.resume(with: error.map { .failure($0) } ?? .success(()))
            })
        }
    }

    func receive() async throws -> DeckDesktopMessage {
        while true {
            let (data, opcode) = try await receiveMessage()
            switch opcode {
            case .binary:
                return try DeckDesktopMessage(serializedBytes: data)
            case .ping, .pong:
                continue
            default:
                throw ConnectionError.unexpectedMessage
            }
        }
    }

    private func receiveMessage() async throws -> (Data, NWProtocolWebSocket.Opcode) {
        try await withCheckedThrowingContinuation { continuation in
            connection.receiveMessage { data, context, _, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let metadata = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata {
                    continuation.resume(returning: (data ?? Data(), metadata.opcode))
                } else {
                    continuation.resume(throwing: ConnectionError.unexpectedMessage)
                }
            }
        }
    }

    func ping(timeout: Duration) async -> Bool {
        await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let once = Once(continuation)
            let timer = Task {
                try await Task.sleep(for: timeout)
                once.resume(with: .success(false))
            }
            let metadata = NWProtocolWebSocket.Metadata(opcode: .ping)
            metadata.setPongHandler(queue) { error in
                timer.cancel()
                once.resume(with: .success(error == nil))
            }
            let context = NWConnection.ContentContext(identifier: "ping", metadata: [metadata])
            connection.send(content: Data(), contentContext: context, isComplete: true, completion: .contentProcessed { error in
                guard error != nil else { return }
                timer.cancel()
                once.resume(with: .success(false))
            })
        }
    }

    func close() {
        connection.cancel()
    }

    private static func context(_ opcode: NWProtocolWebSocket.Opcode) -> NWConnection.ContentContext {
        NWConnection.ContentContext(identifier: "message", metadata: [NWProtocolWebSocket.Metadata(opcode: opcode)])
    }
}

private final class Once<Value: Sendable, Failure: Error>: Sendable {
    private let continuation: Mutex<CheckedContinuation<Value, Failure>?>

    init(_ continuation: CheckedContinuation<Value, Failure>) {
        self.continuation = Mutex(continuation)
    }

    func resume(with result: Result<Value, Failure>) {
        let waiting = continuation.withLock { continuation in
            defer { continuation = nil }
            return continuation
        }
        waiting?.resume(with: result)
    }
}
