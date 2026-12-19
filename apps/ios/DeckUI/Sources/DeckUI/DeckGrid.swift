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

    public static func best(capacity: Int, in size: CGSize, spacing: CGFloat) -> DeckGridMetrics {
        guard capacity > 0, size.width > 0, size.height > 0 else {
            return DeckGridMetrics(columns: 1, rows: 1, side: 0)
        }
        let candidates = (1...capacity).map { columns in
            let rows = (capacity + columns - 1) / columns
            let width = (size.width - spacing * CGFloat(columns - 1)) / CGFloat(columns)
            let height = (size.height - spacing * CGFloat(rows - 1)) / CGFloat(rows)
            return DeckGridMetrics(columns: columns, rows: rows, side: max(0, min(width, height)).rounded(.down))
        }
        let largest = candidates.map(\.side).max() ?? 0
        return candidates
            .filter { $0.side >= largest * 0.9 }
            .min { a, b in
                let emptyA = a.columns * a.rows - capacity
                let emptyB = b.columns * b.rows - capacity
                return emptyA != emptyB ? emptyA < emptyB : a.side > b.side
            } ?? DeckGridMetrics(columns: 1, rows: 1, side: 0)
    }
}

public struct DeckGrid: Layout {
    public var capacity: Int?
    public var spacing: CGFloat

    public init(capacity: Int? = nil, spacing: CGFloat = DeckSpacing.md) {
        self.capacity = capacity
        self.spacing = spacing
    }

    public func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions(by: CGSize(width: 390, height: 640))
    }

    public func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let count = max(capacity ?? subviews.count, subviews.count)
        let metrics = DeckGridMetrics.best(capacity: count, in: bounds.size, spacing: spacing)
        let gridWidth = CGFloat(metrics.columns) * metrics.side + CGFloat(metrics.columns - 1) * spacing
        let gridHeight = CGFloat(metrics.rows) * metrics.side + CGFloat(metrics.rows - 1) * spacing
        let origin = CGPoint(x: bounds.midX - gridWidth / 2, y: bounds.midY - gridHeight / 2)
        for (index, subview) in subviews.enumerated() {
            let column = index % metrics.columns
            let row = index / metrics.columns
            subview.place(
                at: CGPoint(
                    x: origin.x + CGFloat(column) * (metrics.side + spacing),
                    y: origin.y + CGFloat(row) * (metrics.side + spacing)
                ),
                anchor: .topLeading,
                proposal: ProposedViewSize(width: metrics.side, height: metrics.side)
            )
        }
    }
}
