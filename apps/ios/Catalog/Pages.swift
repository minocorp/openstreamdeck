import DeckUI
import SwiftUI

struct KeyPage: View {
    private let columns = [GridItem(.adaptive(minimum: 108, maximum: 120), spacing: DeckSpacing.md, alignment: .top)]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: DeckSpacing.xl) {
                section("Artwork") {
                    sample("Background", DeckKey("Capture", icon: .symbol("camera.viewfinder"), background: .blue))
                    sample("Plain", DeckKey("Terminal", icon: .symbol("apple.terminal.fill")))
                    sample("Picture", DeckKey("Figma", icon: .image(Image(systemName: "app.dashed"))))
                    sample("Title only", DeckKey("VPN"))
                    sample("Artwork only", DeckKey("", icon: .symbol("headphones"), background: .blue))
                    sample("Folder", DeckKey("Music", icon: .symbol("music.note"), background: .pink, isFolder: true))
                    sample("Bright background", DeckKey("Notes", icon: .symbol("note.text"), background: .yellow))
                }
                section("Status") {
                    sample("Running", DeckKey("Build", icon: .symbol("hammer.fill"), background: .indigo, status: .running))
                    sample("Done", DeckKey("Deploy", icon: .symbol("paperplane.fill"), background: .orange, status: .succeeded))
                    sample("Failed", DeckKey("Test", icon: .symbol("testtube.2"), background: .green, status: .failed("Exited with 1")))
                    sample("Long failure", DeckKey("Deploy", icon: .symbol("paperplane.fill"), background: .orange, status: .failed("ssh: connect to host staging port 22")))
                    sample("Disconnected", DeckKey("Capture", icon: .symbol("camera.viewfinder"), background: .blue).disabled(true))
                }
                section("Long titles") {
                    sample("Two lines", DeckKey("Set Slack status to In a meeting", icon: .symbol("bubble.left.fill"), background: .teal))
                    sample("Running", DeckKey("Set Slack status to In a meeting", icon: .symbol("bubble.left.fill"), background: .teal, status: .running))
                }
            }
            .padding(DeckSpacing.lg)
        }
        .background(DeckColor.deck)
        .environment(\.colorScheme, .dark)
    }

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: DeckSpacing.md) {
            Text(title).font(.headline)
            LazyVGrid(columns: columns, alignment: .leading, spacing: DeckSpacing.lg) {
                content()
            }
        }
    }

    private func sample(_ caption: String, _ key: some View) -> some View {
        VStack(alignment: .leading, spacing: DeckSpacing.sm) {
            key.frame(width: 108, height: 108)
            Text(caption).font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct GridPage: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: DeckSpacing.lg) {
                Text("Full page").font(.headline)
                grid(SampleDeck.full)
                Text("Partial page keeps the same grid").font(.headline)
                grid(SampleDeck.partial)
            }
            .padding(DeckSpacing.lg)
        }
        .background(DeckColor.deck)
        .environment(\.colorScheme, .dark)
    }

    private func grid(_ keys: [SampleKey]) -> some View {
        DeckGrid(capacity: SampleDeck.capacity) {
            ForEach(keys) { key in
                DeckKey(key.title, icon: .symbol(key.symbol), background: key.color, isFolder: key.isFolder)
            }
            ForEach(keys.count..<SampleDeck.capacity, id: \.self) { _ in
                DeckEmptyKey()
            }
        }
        .frame(height: 440)
    }
}

struct RowsPage: View {
    var body: some View {
        List {
            Section("ComputerRow") {
                ComputerRow(name: "MacBook Pro", status: .connected)
                ComputerRow(name: "Mac mini", status: .connecting)
                ComputerRow(name: "Studio iMac", status: .notConnected)
            }
            Section("ScannerFrame") {
                ZStack {
                    Color.black
                    ScannerFrame()
                        .stroke(.white, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                        .frame(width: 180, height: 180)
                }
                .frame(height: 240)
                .listRowInsets(EdgeInsets())
            }
        }
    }
}
