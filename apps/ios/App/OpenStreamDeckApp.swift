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

    private var idleTimerDisabled: Bool {
        model.keepAwake && model.session?.isRecentlyConnected == true
    }

    var body: some View {
        @Bindable var model = model
        Group {
            if model.current == nil {
                WelcomeView()
            } else {
                DeckView(session: model.session)
            }
        }
        .environment(\.deckHapticsEnabled, model.hapticsEnabled)
        .sheet(item: $model.sheet, onDismiss: model.cancelPairing) { sheet in
            switch sheet {
            case .add: AddComputerView()
            case .settings: SettingsView()
            }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            switch phase {
            case .active:
                model.setActive(true)
                UIApplication.shared.isIdleTimerDisabled = idleTimerDisabled
            case .background:
                model.setActive(false)
            default:
                break
            }
        }
        .onChange(of: idleTimerDisabled, initial: true) { _, disabled in
            UIApplication.shared.isIdleTimerDisabled = disabled
        }
        .preferredColorScheme(.dark)
    }
}

struct WelcomeView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ContentUnavailableView {
            VStack(spacing: DeckSpacing.lg) {
                DeckIconMark(size: 72)
                Text("No Computers")
                    .font(.title2.bold())
            }
        } description: {
            Text("Install OpenStreamDeck on your computer, then add it here.")
        } actions: {
            Button("Add Computer") { model.sheet = .add }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .controlSize(.large)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(DeckColor.deck)
        .onAppear { Orientation.lock(.allButUpsideDown) }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        Orientation.allowed
    }
}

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
