import CryptoKit
import Foundation
import Synchronization

enum ConnectionError: Error {
    case unreachable
    case unexpectedMessage
}

final class DeckConnection: Sendable {
    static let subprotocol = "deck.v1"
    private static let maximumMessageSize = 32 << 20
    private static let handshakeTimeout = Duration.seconds(5)

    private let session: URLSession
    private let task: URLSessionWebSocketTask

    private init(session: URLSession, task: URLSessionWebSocketTask) {
        self.session = session
        self.task = task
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
        let handshake = Handshake(fingerprint: fingerprint)
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 15
        let session = URLSession(configuration: configuration, delegate: handshake, delegateQueue: nil)
        let task = session.webSocketTask(with: url, protocols: [subprotocol])
        task.maximumMessageSize = maximumMessageSize
        let timer = Task {
            try await Task.sleep(for: handshakeTimeout)
            handshake.finish(.failure(ConnectionError.unreachable))
        }
        defer { timer.cancel() }
        do {
            try await withTaskCancellationHandler {
                try await withCheckedThrowingContinuation { continuation in
                    handshake.wait(continuation)
                    task.resume()
                }
            } onCancel: {
                handshake.finish(.failure(CancellationError()))
            }
            return DeckConnection(session: session, task: task)
        } catch {
            task.cancel()
            session.invalidateAndCancel()
            throw error
        }
    }

    func send(_ message: DeckPhoneMessage) async throws {
        try await task.send(.data(message.serializedData()))
    }

    func receive() async throws -> DeckDesktopMessage {
        guard case .data(let data) = try await task.receive() else { throw ConnectionError.unexpectedMessage }
        return try DeckDesktopMessage(serializedBytes: data)
    }

    func ping(timeout: Duration) async -> Bool {
        await withCheckedContinuation { continuation in
            let once = Once(continuation)
            let timer = Task {
                try await Task.sleep(for: timeout)
                once.resume(false)
            }
            task.sendPing { error in
                timer.cancel()
                once.resume(error == nil)
            }
        }
    }

    func close() {
        task.cancel(with: .normalClosure, reason: nil)
        session.invalidateAndCancel()
    }
}

private final class Handshake: NSObject, URLSessionWebSocketDelegate, Sendable {
    private enum Stage {
        case waiting(CheckedContinuation<Void, any Error>?)
        case done(Result<Void, any Error>)
    }

    private let fingerprint: Data
    private let stage = Mutex(Stage.waiting(nil))

    init(fingerprint: Data) {
        self.fingerprint = fingerprint
    }

    func wait(_ continuation: CheckedContinuation<Void, any Error>) {
        let finished: Result<Void, any Error>? = stage.withLock { stage in
            switch stage {
            case .waiting:
                stage = .waiting(continuation)
                return nil
            case .done(let result):
                return result
            }
        }
        if let finished { continuation.resume(with: finished) }
    }

    func finish(_ result: Result<Void, any Error>) {
        let waiting: CheckedContinuation<Void, any Error>? = stage.withLock { stage in
            guard case .waiting(let continuation) = stage else { return nil }
            stage = .done(result)
            return continuation
        }
        waiting?.resume(with: result)
    }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first,
              Data(SHA256.hash(data: SecCertificateCopyData(leaf) as Data)) == fingerprint
        else { return (.cancelAuthenticationChallenge, nil) }
        return (.useCredential, URLCredential(trust: trust))
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        finish(`protocol` == DeckConnection.subprotocol ? .success(()) : .failure(DeckSession.Failure.incompatible))
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        let rejected = (task.response as? HTTPURLResponse)?.statusCode == 400
        finish(.failure(rejected ? DeckSession.Failure.incompatible : ConnectionError.unreachable))
    }
}

private final class Once<Value: Sendable>: Sendable {
    private let continuation: Mutex<CheckedContinuation<Value, Never>?>

    init(_ continuation: CheckedContinuation<Value, Never>) {
        self.continuation = Mutex(continuation)
    }

    func resume(_ value: Value) {
        let waiting = continuation.withLock { continuation in
            defer { continuation = nil }
            return continuation
        }
        waiting?.resume(returning: value)
    }
}
