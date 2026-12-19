import DeckUI
import SwiftUI
import UIKit

@main
struct CatalogApp: App {
    init() {
        UIPageControl.appearance().currentPageIndicatorTintColor = .label
        UIPageControl.appearance().pageIndicatorTintColor = .tertiaryLabel
    }

    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

struct RootView: View {
    private let screen = UserDefaults.standard.string(forKey: "screen").flatMap(CatalogPage.init(rawValue:))

    var body: some View {
        if let screen {
            NavigationStack {
                screen.destination.navigationTitle(screen.title)
            }
        } else {
            CatalogView()
        }
    }
}

enum CatalogPage: String, CaseIterable, Hashable, Identifiable {
    case key, grid, rows

    var id: String { rawValue }

    var title: String {
        switch self {
        case .key: "DeckKey"
        case .grid: "DeckGrid"
        case .rows: "ComputerRow · ScannerFrame"
        }
    }

    @MainActor @ViewBuilder var destination: some View {
        switch self {
        case .key: KeyPage()
        case .grid: GridPage()
        case .rows: RowsPage()
        }
    }
}

struct CatalogView: View {
    var body: some View {
        NavigationStack {
            List(CatalogPage.allCases) { page in
                NavigationLink(page.title, value: page)
            }
            .navigationTitle("DeckUI")
            .navigationDestination(for: CatalogPage.self) { page in
                page.destination.navigationTitle(page.title)
            }
        }
    }
}
