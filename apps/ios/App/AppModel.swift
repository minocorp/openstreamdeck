import DeckKit
import Foundation
import Observation
import UIKit

@Observable @MainActor
final class AppModel {
    enum Sheet: String, Identifiable {
        case add
        case settings

        var id: Self { self }
    }

    private enum Key {
        static let computers = "computers"
        static let currentID = "currentID"
        static let keepAwake = "keepAwake"
    }

    private(set) var computers: [Computer]
    private(set) var currentID: String?
    private(set) var session: DeckSession?
    private(set) var pairingLink: PairingLink?
    private(set) var didPair = false
    var sheet: Sheet?
    var keepAwake: Bool {
        didSet { defaults.set(keepAwake, forKey: Key.keepAwake) }
    }

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var isActive = false

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        defaults.register(defaults: [Key.keepAwake: true])
        keepAwake = defaults.bool(forKey: Key.keepAwake)
        let computers = defaults.data(forKey: Key.computers).flatMap { try? JSONDecoder().decode([Computer].self, from: $0) } ?? []
        self.computers = computers
        currentID = defaults.string(forKey: Key.currentID).flatMap { id in computers.contains { $0.id == id } ? id : nil } ?? computers.first?.id
        Keychain.removeTokens(except: Set(computers.map(\.id)))
    }

    var current: Computer? {
        computers.first { $0.id == currentID }
    }

    func setActive(_ active: Bool) {
        isActive = active
        if !active {
            session?.stop()
        } else if session == nil {
            connect()
        } else {
            session?.start()
        }
    }

    func open(_ url: URL) {
        guard let link = PairingLink(url) else { return }
        pair(link)
    }

    func pair(_ link: PairingLink) {
        sheet = .add
        didPair = false
        pairingLink = link
        let computer = Computer(link: link, name: computers.first { $0.id == link.desktopID }?.name ?? "")
        replace(with: DeckSession(computer: computer, credential: .pairingCode(link.code), deviceName: UIDevice.current.name) { [weak self] welcome in
            self?.welcomed(computer, welcome)
        })
    }

    func cancelPairing() {
        didPair = false
        guard pairingLink != nil else { return }
        pairingLink = nil
        connect()
    }

    func select(_ id: String) {
        guard id != currentID, computers.contains(where: { $0.id == id }) else { return }
        currentID = id
        save()
        connect()
    }

    func forget(_ id: String) {
        computers.removeAll { $0.id == id }
        Keychain.removeToken(for: id)
        if currentID == id {
            currentID = computers.first?.id
            connect()
        }
        save()
    }

    private func connect() {
        guard let computer = current else {
            replace(with: nil)
            return
        }
        let token = Keychain.token(for: computer.id) ?? ""
        replace(with: DeckSession(computer: computer, credential: .token(token), deviceName: UIDevice.current.name) { [weak self] welcome in
            self?.welcomed(computer, welcome)
        })
    }

    private func replace(with next: DeckSession?) {
        session?.stop()
        session = next
        if isActive || pairingLink != nil { next?.start() }
    }

    private func welcomed(_ computer: Computer, _ welcome: DeckWelcome) {
        var computer = computer
        computer.name = welcome.desktopName
        if !welcome.issuedToken.isEmpty { Keychain.setToken(welcome.issuedToken, for: computer.id) }
        if let index = computers.firstIndex(where: { $0.id == computer.id }) {
            computers[index] = computer
        } else {
            computers.append(computer)
        }
        currentID = computer.id
        save()
        if pairingLink != nil {
            pairingLink = nil
            didPair = true
            Task {
                try? await Task.sleep(for: .milliseconds(800))
                if didPair { sheet = nil }
            }
        }
    }

    private func save() {
        defaults.set(try? JSONEncoder().encode(computers), forKey: Key.computers)
        defaults.set(currentID, forKey: Key.currentID)
    }
}
