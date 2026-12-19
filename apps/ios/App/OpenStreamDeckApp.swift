import DeckUI
import SwiftUI
import UIKit

@main
struct OpenStreamDeckApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .onOpenURL { model.open($0) }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var model = model
        Group {
            if model.current == nil {
                WelcomeView()
            } else {
                DeckView(session: model.session)
            }
        }
        .sheet(item: $model.sheet, onDismiss: model.cancelPairing) { sheet in
            switch sheet {
            case .add: AddComputerView()
            case .settings: SettingsView()
            }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            switch phase {
            case .active: model.setActive(true)
            case .background: model.setActive(false)
            default: break
            }
        }
        .onChange(of: model.keepAwake, initial: true) { _, keepAwake in
            UIApplication.shared.isIdleTimerDisabled = keepAwake
        }
        .preferredColorScheme(.dark)
    }
}

struct WelcomeView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ContentUnavailableView {
            Label("No Computers", systemImage: "laptopcomputer")
        } description: {
            Text("Install OpenStreamDeck on your Mac, then add it here.")
        } actions: {
            Button("Add Computer") { model.sheet = .add }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
        }
        .background(DeckColor.background)
    }
}
