import CryptoKit
import Foundation
import Network
import Synchronization

enum ConnectionError: Error {
    case unreachable
    case unexpectedMessage
    case localNetworkDenied
}

protocol DeckTransport: AnyObject, Sendable {
    func send(_ message: DeckPhoneMessage) async throws
    func receive() async throws -> DeckDesktopMessage
    func ping(timeout: Duration) async -> Bool
    func close()
}

final class DeckConnection: DeckTransport, Sendable {
    static let subprotocol = "deck.v2"
    static let bonjourServiceType = "_openstreamdeck._tcp"
    private static let maximumMessageSize = 32 << 20
    private static let handshakeTimeout = Duration.seconds(5)
    private static let bonjourTimeout = Duration.milliseconds(3500)
    private static let permissionWaitGrace = Duration.seconds(10)

    private let connection: NWConnection
    private let queue: DispatchQueue

    private init(connection: NWConnection, queue: DispatchQueue) {
        self.connection = connection
        self.queue = queue
    }

    static func open(_ computer: Computer, isPairing: Bool = false) async throws -> DeckConnection {
        var targets: [(NWEndpoint, String?, Duration)] = computer.urls.map { (.url($0), nil, handshakeTimeout) }
        if !computer.id.isEmpty {
            let service = NWEndpoint.service(name: computer.id, type: bonjourServiceType, domain: "local.", interface: nil)
            targets.insert((service, "\(computer.id).local", bonjourTimeout), at: 0)
        }

        return try await withThrowingTaskGroup(of: Result<DeckConnection, any Error>.self) { group in
            for (endpoint, hostHeader, timeout) in targets {
                group.addTask {
                    do {
                        return .success(try await handshake(
                            endpoint,
                            hostHeader: hostHeader,
                            fingerprint: computer.fingerprint,
                            timeout: timeout,
                            allowPermissionGrace: isPairing
                        ))
                    } catch {
                        return .failure(error)
                    }
                }
            }
            var failure: any Error = ConnectionError.unreachable
            var sawLocalNetworkDenied = false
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
                case .failure(ConnectionError.localNetworkDenied):
                    sawLocalNetworkDenied = true
                case .failure:
                    continue
                }
            }
            try Task.checkCancellation()
            if failure is DeckSession.Failure {
                throw failure
            }
            if sawLocalNetworkDenied {
                throw DeckSession.Failure.localNetworkDenied
            }
            throw failure
        }
    }

    private static func handshake(
        _ endpoint: NWEndpoint,
        hostHeader: String?,
        fingerprint: Data,
        timeout: Duration,
        allowPermissionGrace: Bool
    ) async throws -> DeckConnection {
        let queue = DispatchQueue(label: "ai.minocorp.openstreamdeck.connection")
        let connection = NWConnection(to: endpoint, using: parameters(hostHeader: hostHeader, fingerprint: fingerprint, queue: queue))
        let timerBox = Mutex<Task<Void, Never>?>(nil)
        let scheduleCancel: @Sendable (Duration) -> Void = { duration in
            timerBox.withLock { current in
                current?.cancel()
                current = Task {
                    try? await Task.sleep(for: duration)
                    guard !Task.isCancelled else { return }
                    connection.cancel()
                }
            }
        }
        scheduleCancel(timeout)
        defer { timerBox.withLock { $0?.cancel(); $0 = nil } }
        do {
            try await withTaskCancellationHandler {
                try await ready(connection, queue: queue) {
                    if allowPermissionGrace {
                        scheduleCancel(permissionWaitGrace)
                    }
                }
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

    private static func parameters(hostHeader: String?, fingerprint: Data, queue: DispatchQueue) -> NWParameters {
        let tls = NWProtocolTLS.Options()
        sec_protocol_options_add_tls_application_protocol(tls.securityProtocolOptions, "http/1.1")
        if let hostHeader {
            sec_protocol_options_set_tls_server_name(tls.securityProtocolOptions, hostHeader)
        }
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, trust, complete in
            let chain = SecTrustCopyCertificateChain(sec_trust_copy_ref(trust).takeRetainedValue()) as? [SecCertificate]
            complete(chain?.first.map { Data(SHA256.hash(data: SecCertificateCopyData($0) as Data)) == fingerprint } ?? false)
        }, queue)
        let websocket = NWProtocolWebSocket.Options()
        websocket.setSubprotocols([subprotocol])
        websocket.maximumMessageSize = maximumMessageSize
        websocket.autoReplyPing = true
        if let hostHeader {
            websocket.setAdditionalHeaders([("Host", hostHeader)])
        }
        let parameters = NWParameters(tls: tls)
        parameters.includePeerToPeer = true
        parameters.defaultProtocolStack.applicationProtocols.insert(websocket, at: 0)
        return parameters
    }

    private static func ready(
        _ connection: NWConnection,
        queue: DispatchQueue,
        onLocalNetworkWait: @escaping @Sendable () -> Void
    ) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            let once = Once(continuation)
            let denied = Mutex(false)
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    connection.stateUpdateHandler = nil
                    once.resume(with: .success(()))
                case .waiting(let error):
                    if Self.isLocalNetworkDenied(connection: connection, error: error) {
                        let firstTime = denied.withLock { value -> Bool in
                            if value { return false }
                            value = true
                            return true
                        }
                        if firstTime { onLocalNetworkWait() }
                    } else {
                        connection.stateUpdateHandler = nil
                        once.resume(with: .failure(ConnectionError.unreachable))
                    }
                case .failed(let error):
                    connection.stateUpdateHandler = nil
                    let wasDenied = denied.withLock { $0 } || Self.isLocalNetworkDenied(connection: connection, error: error)
                    once.resume(with: .failure(wasDenied ? ConnectionError.localNetworkDenied : ConnectionError.unreachable))
                case .cancelled:
                    connection.stateUpdateHandler = nil
                    let wasDenied = denied.withLock { $0 } || connection.currentPath?.unsatisfiedReason == .localNetworkDenied
                    once.resume(with: .failure(wasDenied ? ConnectionError.localNetworkDenied : ConnectionError.unreachable))
                default:
                    break
                }
            }
            connection.start(queue: queue)
            if Task.isCancelled { connection.cancel() }
        }
    }

    private static func isLocalNetworkDenied(connection: NWConnection, error: NWError) -> Bool {
        if connection.currentPath?.unsatisfiedReason == .localNetworkDenied {
            return true
        }
        if case .dns(let code) = error, code == -65570 {
            return true
        }
        return false
    }

    func send(_ message: DeckPhoneMessage) async throws {
        let data = try message.serializedData()
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            let once = Once(continuation)
            connection.send(content: data, contentContext: Self.context(.binary), isComplete: true, completion: .contentProcessed { error in
                once.resume(with: error.map { .failure($0) } ?? .success(()))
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
            let once = Once(continuation)
            connection.receiveMessage { data, context, _, error in
                if let error {
                    once.resume(with: .failure(error))
                } else if let metadata = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata {
                    once.resume(with: .success((data ?? Data(), metadata.opcode)))
                } else {
                    once.resume(with: .failure(ConnectionError.unexpectedMessage))
                }
            }
        }
    }

    func ping(timeout: Duration) async -> Bool {
        let box = Mutex<Once<Bool, Never>?>(nil)
        let timerBox = Mutex<Task<Void, Never>?>(nil)
        return await withTaskCancellationHandler {
            await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
                let once = Once(continuation)
                box.withLock { $0 = once }
                if Task.isCancelled {
                    once.resume(with: .success(false))
                    return
                }
                let timer = Task {
                    try? await Task.sleep(for: timeout)
                    once.resume(with: .success(false))
                }
                timerBox.withLock { $0 = timer }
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
        } onCancel: {
            timerBox.withLock { $0 }?.cancel()
            box.withLock { $0 }?.resume(with: .success(false))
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
