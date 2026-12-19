// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "DeckUI",
    defaultLocalization: "en",
    platforms: [.iOS(.v26)],
    products: [
        .library(name: "DeckUI", targets: ["DeckUI"]),
    ],
    targets: [
        .target(name: "DeckUI", resources: [.process("Localizable.xcstrings")]),
        .testTarget(name: "DeckUITests", dependencies: ["DeckUI"]),
    ]
)
