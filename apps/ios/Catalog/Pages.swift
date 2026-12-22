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
                    sample("Navigation", DeckKey("Back", icon: .symbol("arrow.backward"), role: .navigation))
                    sample("Empty", DeckEmptyKey())
                    sample("Picture", DeckKey("Figma", icon: .image(Image(systemName: "app.dashed"))))
                    sample("Title only", DeckKey("VPN"))
                    sample("Artwork only", DeckKey("", icon: .symbol("headphones"), background: .blue))
                    sample("Folder", DeckKey("Music", icon: .symbol("music.note"), background: .pink, isFolder: true))
                    sample("Bright background", DeckKey("Notes", icon: .symbol("note.text"), background: .yellow))
                }
                section("Covering pictures") {
                    sample("Photo", DeckKey("Trip", icon: .cover(SampleArt.photo)))
                    sample("Photo only", DeckKey("", icon: .cover(SampleArt.photo)))
                    sample("App icon", DeckKey("", icon: .cover(SampleArt.appIcon)))
                    sample("Folder", DeckKey("Albums", icon: .cover(SampleArt.photo), isFolder: true))
                    sample("Running", DeckKey("Trip", icon: .cover(SampleArt.photo), status: .running))
                    sample("Done", DeckKey("", icon: .cover(SampleArt.appIcon), status: .succeeded))
                    sample("Failed", DeckKey("Trip", icon: .cover(SampleArt.photo), status: .failed("Exited with 1")))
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
                Text("Full page, 5 × 3").font(.headline)
                grid(SampleDeck.full, columns: 5, rows: 3)
                Text("Partial page keeps the same grid").font(.headline)
                grid(SampleDeck.partial, columns: 5, rows: 3)
                Text("Tall, 3 × 5").font(.headline)
                grid(SampleDeck.full, columns: 3, rows: 5)
                Text("Large, 8 × 4").font(.headline)
                grid(SampleDeck.full, columns: 8, rows: 4)
            }
            .padding(DeckSpacing.lg)
        }
        .background(DeckColor.deck)
        .environment(\.colorScheme, .dark)
    }

    private func grid(_ keys: [SampleKey], columns: Int, rows: Int) -> some View {
        let shown = keys.prefix(columns * rows)
        let spacing = DeckGridMetrics.spacing(columns: columns, rows: rows, compact: true)
        return DeckGrid(columns: columns, rows: rows, spacing: spacing) {
            ForEach(shown) { key in
                DeckKey(key.title, icon: .symbol(key.symbol), background: key.color, isFolder: key.isFolder)
            }
            ForEach(shown.count..<columns * rows, id: \.self) { _ in
                DeckEmptyKey()
            }
        }
        .frame(height: rows > columns ? 600 : 300)
    }
}

struct RowsPage: View {
    var body: some View {
        List {
            Section("DeckIconMark") {
                HStack {
                    Spacer()
                    DeckIconMark(size: 72)
                    Spacer()
                }
                .padding(.vertical, DeckSpacing.md)
            }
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
