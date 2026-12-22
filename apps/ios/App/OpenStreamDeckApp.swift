import DeckKit
import DeckUI
import SwiftUI
import UIKit

@main
struct OpenStreamDeckApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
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
            Text("Install OpenStreamDeck on your computer, then add it here.")
        } actions: {
            Button("Add Computer") { model.sheet = .add }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
        }
        .background(DeckColor.background)
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        Orientation.allowed
    }
}

/// Turns an iPhone to the shape of the deck's grid: wide grids sideways, tall ones upright. An iPad turns freely
/// and fits the grid to whichever way it is held.
@MainActor
enum Orientation {
    fileprivate static var allowed = UIInterfaceOrientationMask.allButUpsideDown

    static func mask(for grid: DeckSession.Grid) -> UIInterfaceOrientationMask {
        if grid.columns > grid.rows { return .landscape }
        if grid.rows > grid.columns { return .portrait }
        return .allButUpsideDown
    }

    static func lock(_ mask: UIInterfaceOrientationMask) {
        guard UIDevice.current.userInterfaceIdiom == .phone, mask != allowed else { return }
        allowed = mask
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                window.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            }
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { _ in }
        }
    }
}
