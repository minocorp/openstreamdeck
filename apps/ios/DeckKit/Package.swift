// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "DeckKit",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [
        .library(name: "DeckKit", targets: ["DeckKit"]),
    ],
    dependencies: [
        .package(url: "https://github.com/apple/swift-protobuf.git", exact: "1.44.0"),
    ],
    targets: [
        .target(name: "DeckKit", dependencies: [.product(name: "SwiftProtobuf", package: "swift-protobuf")]),
        .testTarget(name: "DeckKitTests", dependencies: ["DeckKit"]),
    ]
)
