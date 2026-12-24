import SwiftUI

public struct ComputerRow: View {
    public enum Status: Equatable, Sendable {
        case connected
        case connecting
        case notConnected

        public var text: String {
            switch self {
            case .connected: String(localized: "Connected", bundle: .module)
            case .connecting: String(localized: "Connecting", bundle: .module)
            case .notConnected: String(localized: "Not Connected", bundle: .module)
            }
        }

        public var indicatorColor: Color {
            switch self {
            case .connected: DeckColor.success
            case .connecting: DeckColor.warning
            case .notConnected: .secondary.opacity(0.45)
            }
        }
    }

    private let name: String
    private let status: Status

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    public init(name: String, status: Status) {
        self.name = name
        self.status = status
    }

    public var body: some View {
        let isStacked = dynamicTypeSize.isAccessibilitySize
        let layout = isStacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: DeckSpacing.xs))
            : AnyLayout(HStackLayout(spacing: DeckSpacing.sm))
        layout {
            Text(name)
                .lineLimit(isStacked ? nil : 1)
            if !isStacked {
                Spacer(minLength: DeckSpacing.sm)
            }
            statusLabel
        }
        .accessibilityElement(children: .combine)
    }

    private var statusLabel: some View {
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
                .foregroundStyle(.secondary)
        }
    }
}

public struct ScannerFrame: Shape {
    public var cornerLength: CGFloat
    public var cornerRadius: CGFloat

    public init(cornerLength: CGFloat = 36, cornerRadius: CGFloat = 20) {
        self.cornerLength = cornerLength
        self.cornerRadius = cornerRadius
    }

    public func path(in rect: CGRect) -> Path {
        let l = min(cornerLength, min(rect.width, rect.height) / 2)
        let r = min(cornerRadius, l)
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.minY + l))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + r))
        path.addQuadCurve(to: CGPoint(x: rect.minX + r, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.minX + l, y: rect.minY))
        path.move(to: CGPoint(x: rect.maxX - l, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX - r, y: rect.minY))
        path.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + r), control: CGPoint(x: rect.maxX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + l))
        path.move(to: CGPoint(x: rect.maxX, y: rect.maxY - l))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - r))
        path.addQuadCurve(to: CGPoint(x: rect.maxX - r, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.maxX - l, y: rect.maxY))
        path.move(to: CGPoint(x: rect.minX + l, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + r, y: rect.maxY))
        path.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - r), control: CGPoint(x: rect.minX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - l))
        return path
    }
}
