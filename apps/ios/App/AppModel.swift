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
        static let hapticsEnabled = "hapticsEnabled"
        static let deviceName = "deviceName"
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

    var hapticsEnabled: Bool {
        didSet { defaults.set(hapticsEnabled, forKey: Key.hapticsEnabled) }
    }

    private(set) var customDeviceName: String

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var isActive = false
    @ObservationIgnored private var dismissTask: Task<Void, Never>?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        defaults.register(defaults: [
            Key.keepAwake: true,
            Key.hapticsEnabled: true,
        ])
        keepAwake = defaults.bool(forKey: Key.keepAwake)
        hapticsEnabled = defaults.bool(forKey: Key.hapticsEnabled)
        customDeviceName = defaults.string(forKey: Key.deviceName) ?? ""
        let computers = defaults.data(forKey: Key.computers).flatMap { try? JSONDecoder().decode([Computer].self, from: $0) } ?? []
        self.computers = computers
        currentID = defaults.string(forKey: Key.currentID).flatMap { id in computers.contains { $0.id == id } ? id : nil } ?? computers.first?.id
        let validIDs = Set(computers.map(\.id))
        Keychain.removeTokens(except: validIDs)
        DeckCache.shared.retain(only: validIDs)
    }

    var current: Computer? {
        computers.first { $0.id == currentID }
    }

    var effectiveDeviceName: String {
        let trimmed = customDeviceName.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? UIDevice.current.name : trimmed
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
        dismissTask?.cancel()
        sheet = .add
        didPair = false
        pairingLink = link
        let computer = Computer(link: link, name: computers.first { $0.id == link.desktopID }?.name ?? "")
        replace(with: DeckSession(computer: computer, credential: .pairingCode(link.code), deviceName: effectiveDeviceName, cache: .shared) { [weak self] welcome in
            self?.welcomed(computer, welcome)
        })
    }

    func retryPairing() {
        guard let link = pairingLink else { return }
        pair(link)
    }

    func cancelPairing() {
        dismissTask?.cancel()
        didPair = false
        guard pairingLink != nil else { return }
        pairingLink = nil
        connect()
    }

    func reconnect() {
        if let session {
            session.retry()
        } else {
            connect()
        }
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
        DeckCache.shared.remove(for: id)
        if currentID == id {
            currentID = computers.first?.id
            connect()
        }
        save()
    }

    func updateDeviceName(_ rawName: String) {
        let trimmed = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed != customDeviceName else { return }
        customDeviceName = trimmed
        defaults.set(trimmed, forKey: Key.deviceName)
        if pairingLink == nil, current != nil {
            connect()
        }
    }

    private func connect() {
        guard let computer = current else {
            replace(with: nil)
            return
        }
        let token = Keychain.token(for: computer.id) ?? ""
        replace(with: DeckSession(computer: computer, credential: .token(token), deviceName: effectiveDeviceName, cache: .shared) { [weak self] welcome in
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
            dismissTask?.cancel()
            dismissTask = Task {
                try? await Task.sleep(for: .milliseconds(800))
                guard !Task.isCancelled else { return }
                if didPair { sheet = nil }
            }
        }
    }

    private func save() {
        defaults.set(try? JSONEncoder().encode(computers), forKey: Key.computers)
        defaults.set(currentID, forKey: Key.currentID)
    }
}
