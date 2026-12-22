import SwiftUI

public struct DeckGridMetrics: Equatable, Sendable {
    public let columns: Int
    public let rows: Int
    public let side: CGFloat

    public init(columns: Int, rows: Int, side: CGFloat) {
        self.columns = columns
        self.rows = rows
        self.side = side
    }

    public static func fitting(columns: Int, rows: Int, in size: CGSize, spacing: CGFloat) -> DeckGridMetrics {
        let columns = max(columns, 1)
        let rows = max(rows, 1)
        let width = (size.width - spacing * CGFloat(columns - 1)) / CGFloat(columns)
        let height = (size.height - spacing * CGFloat(rows - 1)) / CGFloat(rows)
        return DeckGridMetrics(columns: columns, rows: rows, side: max(0, min(width, height)).rounded(.down))
    }

    public static func spacing(columns: Int, rows: Int, compact: Bool) -> CGFloat {
        let dense = max(columns, rows)
        if compact {
            if dense >= 8 { return 6 }
            if dense >= 6 { return 8 }
            return DeckSpacing.md
        }
        if dense >= 7 { return 10 }
        return DeckSpacing.md
    }
}

public struct DeckGrid: Layout {
    public var columns: Int
    public var rows: Int
    public var spacing: CGFloat

    public init(columns: Int = 5, rows: Int = 3, spacing: CGFloat = DeckSpacing.md) {
        self.columns = columns
        self.rows = rows
        self.spacing = spacing
    }

    public func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions(by: CGSize(width: 390, height: 640))
    }

    public func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let metrics = DeckGridMetrics.fitting(columns: columns, rows: rows, in: bounds.size, spacing: spacing)
        let gridWidth = CGFloat(metrics.columns) * metrics.side + CGFloat(metrics.columns - 1) * spacing
        let gridHeight = CGFloat(metrics.rows) * metrics.side + CGFloat(metrics.rows - 1) * spacing
        let origin = CGPoint(x: bounds.midX - gridWidth / 2, y: bounds.midY - gridHeight / 2)
        for (index, subview) in subviews.enumerated() {
            guard index < metrics.columns * metrics.rows else {
                subview.place(at: origin, proposal: .zero)
                continue
            }
            subview.place(
                at: CGPoint(
                    x: origin.x + CGFloat(index % metrics.columns) * (metrics.side + spacing),
                    y: origin.y + CGFloat(index / metrics.columns) * (metrics.side + spacing)
                ),
                anchor: .topLeading,
                proposal: ProposedViewSize(width: metrics.side, height: metrics.side)
            )
        }
    }
}
