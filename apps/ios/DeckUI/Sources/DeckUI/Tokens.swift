import SwiftUI
import UIKit

public enum DeckSpacing {
    public static let xs: CGFloat = 4
    public static let sm: CGFloat = 8
    public static let md: CGFloat = 12
    public static let lg: CGFloat = 16
    public static let xl: CGFloat = 24
}

public enum DeckColor {
    public static let background = Color(uiColor: .systemGroupedBackground)
    public static let deck = Color.black
    public static let key = Color(white: 0.12)
    public static let emptyKey = Color(white: 0.06)
    public static let success = Color(uiColor: .systemGreen)
}
