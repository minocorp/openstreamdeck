import Foundation
import Network

enum NetworkAvailability: Equatable, Sendable {
    case satisfied(interfaceIDs: [Int])
    case unsatisfied

    var isSatisfied: Bool {
        if case .satisfied = self { true } else { false }
    }
}

enum NetworkMonitor {
    static func updates() -> AsyncStream<NetworkAvailability> {
        AsyncStream(bufferingPolicy: .bufferingNewest(1)) { continuation in
            let monitor = NWPathMonitor()
            let queue = DispatchQueue(label: "ai.minocorp.openstreamdeck.network-monitor")
            monitor.pathUpdateHandler = { path in
                if path.status == .satisfied {
                    continuation.yield(.satisfied(interfaceIDs: path.availableInterfaces.map(\.index)))
                } else {
                    continuation.yield(.unsatisfied)
                }
            }
            continuation.onTermination = { _ in
                monitor.cancel()
            }
            monitor.start(queue: queue)
        }
    }
}
