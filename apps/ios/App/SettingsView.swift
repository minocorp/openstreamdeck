import DeckKit
import DeckUI
import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var path: [String] = []

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $path) {
            Form {
                Section("Computers") {
                    ForEach(model.computers) { computer in
                        NavigationLink(value: computer.id) {
                            ComputerRow(name: computer.name, status: model.status(of: computer))
                        }
                    }
                    Button("Add Computer") { model.sheet = .add }
                }
                Section {
                    Toggle("Keep Screen On", isOn: $model.keepAwake)
                } footer: {
                    Text("The screen stays on while the deck is open.")
                }
                Section {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                    NavigationLink("Open Source Licenses") { LicensesView() }
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { id in
                ComputerDetailView(id: id) {
                    path.removeAll()
                    model.forget(id)
                }
            }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}

extension AppModel {
    func status(of computer: Computer) -> ComputerRow.Status {
        guard computer.id == currentID, pairingLink == nil, let session else { return .notConnected }
        switch session.state {
        case .connected: return .connected
        case .connecting, .reconnecting: return .connecting
        case .failed: return .notConnected
        }
    }
}

struct ComputerDetailView: View {
    let id: String
    let forget: () -> Void
    @Environment(AppModel.self) private var model
    @State private var confirming = false

    var body: some View {
        if let computer = model.computers.first(where: { $0.id == id }) {
            Form {
                Section {
                    LabeledContent("Name", value: computer.name)
                    LabeledContent("Status", value: model.status(of: computer).text)
                }
                if computer.id != model.currentID {
                    Section {
                        Button("Connect to This Computer") { model.select(computer.id) }
                    }
                }
                Section {
                    Button("Remove This Computer", role: .destructive) { confirming = true }
                } footer: {
                    Text("To connect again, scan a new code on this computer.")
                }
            }
            .navigationTitle(computer.name)
            .navigationBarTitleDisplayMode(.inline)
            .confirmationDialog("Remove this computer?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Remove", role: .destructive, action: forget)
            } message: {
                Text(computer.name)
            }
        }
    }
}

struct LicensesView: View {
    var body: some View {
        List {
            LabeledContent {
                Text(verbatim: "Apache-2.0")
            } label: {
                Text(verbatim: "SwiftProtobuf")
            }
        }
        .navigationTitle("Open Source Licenses")
        .navigationBarTitleDisplayMode(.inline)
    }
}
