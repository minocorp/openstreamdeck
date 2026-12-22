import DeckKit
import DeckUI
import SwiftUI
import UIKit

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var path: [String] = []
    @State private var draftDeviceName = ""

    private var isPhone: Bool {
        UIDevice.current.userInterfaceIdiom == .phone
    }

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $path) {
            Form {
                Section("Computers") {
                    ForEach(model.computers) { computer in
                        NavigationLink(value: computer.id) {
                            ComputerRow(name: computer.displayName, status: model.status(of: computer))
                        }
                    }
                    Button {
                        model.sheet = .add
                    } label: {
                        Label("Add Computer", systemImage: "plus")
                    }
                }

                Section {
                    Toggle("Keep Screen On", isOn: $model.keepAwake)
                    if isPhone {
                        Toggle("Haptic Feedback", isOn: $model.hapticsEnabled)
                    }
                    LabeledContent("Device Name") {
                        TextField(UIDevice.current.name, text: $draftDeviceName)
                            .multilineTextAlignment(.trailing)
                            .submitLabel(.done)
                            .onSubmit { model.updateDeviceName(draftDeviceName) }
                    }
                } header: {
                    Text("Deck")
                } footer: {
                    Text("The screen stays on while the deck is open. Your device name appears in OpenStreamDeck on your computer.")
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
                    Button("Done") {
                        model.updateDeviceName(draftDeviceName)
                        dismiss()
                    }
                }
            }
            .onAppear { draftDeviceName = model.customDeviceName }
            .onDisappear { model.updateDeviceName(draftDeviceName) }
        }
    }
}

extension AppModel {
    func status(of computer: Computer) -> ComputerRow.Status {
        guard computer.id == currentID, pairingLink == nil, let session else { return .notConnected }
        switch session.state {
        case .connected: return .connected
        case .connecting, .reconnecting: return .connecting
        case .offline, .failed: return .notConnected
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
            let status = model.status(of: computer)
            Form {
                Section {
                    LabeledContent("Name", value: computer.displayName)
                    LabeledContent("Status") {
                        HStack(spacing: DeckSpacing.sm) {
                            if status == .connecting {
                                ProgressView()
                                    .controlSize(.small)
                            } else {
                                Circle()
                                    .fill(status.indicatorColor)
                                    .frame(width: 8, height: 8)
                            }
                            Text(status.text)
                        }
                    }
                }

                if computer.id != model.currentID {
                    Section {
                        Button("Connect to This Computer") { model.select(computer.id) }
                    }
                } else if status != .connected {
                    Section {
                        Button("Reconnect") { model.reconnect() }
                    }
                }

                Section {
                    Button("Remove This Computer", role: .destructive) { confirming = true }
                } footer: {
                    Text("To connect again, scan a new code on this computer.")
                }
            }
            .navigationTitle(computer.displayName)
            .navigationBarTitleDisplayMode(.inline)
            .confirmationDialog("Remove this computer?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Remove", role: .destructive, action: forget)
            } message: {
                Text(computer.displayName)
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
