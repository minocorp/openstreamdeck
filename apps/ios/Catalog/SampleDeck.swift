import DeckUI
import SwiftUI

extension KeyColor {
    static let red = KeyColor(rgb: 0xE9152D)
    static let orange = KeyColor(rgb: 0xC55300)
    static let yellow = KeyColor(rgb: 0xFFCC00)
    static let green = KeyColor(rgb: 0x008932)
    static let teal = KeyColor(rgb: 0x008198)
    static let cyan = KeyColor(rgb: 0x007EAE)
    static let blue = KeyColor(rgb: 0x1E6EF4)
    static let indigo = KeyColor(rgb: 0x564ADE)
    static let purple = KeyColor(rgb: 0xB02FC2)
    static let pink = KeyColor(rgb: 0xE7124D)
}

struct SampleKey: Identifiable {
    let id = UUID()
    let title: String
    let symbol: String
    var color: KeyColor?
    var isFolder = false
}

enum SampleDeck {
    static let full: [SampleKey] = [
        SampleKey(title: "Capture", symbol: "camera.viewfinder", color: .blue),
        SampleKey(title: "Build", symbol: "hammer.fill", color: .indigo),
        SampleKey(title: "Test", symbol: "testtube.2", color: .green),
        SampleKey(title: "Deploy", symbol: "paperplane.fill", color: .orange),
        SampleKey(title: "Terminal", symbol: "apple.terminal.fill"),
        SampleKey(title: "Music", symbol: "music.note", color: .pink, isFolder: true),
        SampleKey(title: "Play/Pause", symbol: "playpause.fill", color: .red),
        SampleKey(title: "Volume Up", symbol: "speaker.wave.3.fill"),
        SampleKey(title: "Mute", symbol: "speaker.slash.fill"),
        SampleKey(title: "Focus", symbol: "moon.fill", color: .indigo),
        SampleKey(title: "Away", symbol: "cup.and.saucer.fill"),
        SampleKey(title: "Signature", symbol: "signature", color: .cyan),
        SampleKey(title: "Open PR", symbol: "arrow.triangle.pull", color: .purple),
        SampleKey(title: "In a meeting", symbol: "bubble.left.fill", color: .teal),
        SampleKey(title: "Lock Screen", symbol: "lock.fill"),
    ]

    static let partial: [SampleKey] = [
        SampleKey(title: "Notes", symbol: "note.text", color: .yellow),
        SampleKey(title: "Record", symbol: "record.circle", color: .red),
        SampleKey(title: "Dark Mode", symbol: "circle.lefthalf.filled"),
    ]
}

/// Pictures that stand in for a photo and an app icon, drawn once so the catalog needs no assets.
@MainActor
enum SampleArt {
    static let photo = render(
        MeshGradient(
            width: 3,
            height: 3,
            points: [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.6, 0.4], [1, 0.5], [0, 1], [0.5, 1], [1, 1]],
            colors: [.indigo, .purple, .pink, .blue, .orange, .pink, .teal, .yellow, .orange]
        )
    )

    static let appIcon = render(
        ZStack {
            LinearGradient(colors: [.white, Color(white: 0.9)], startPoint: .top, endPoint: .bottom)
            Image(systemName: "swift")
                .font(.system(size: 132, weight: .bold))
                .foregroundStyle(.orange)
        }
    )

    private static func render(_ view: some View) -> Image {
        let renderer = ImageRenderer(content: view.frame(width: 256, height: 256))
        renderer.scale = 2
        return renderer.uiImage.map { Image(uiImage: $0) } ?? Image(systemName: "photo")
    }
}
