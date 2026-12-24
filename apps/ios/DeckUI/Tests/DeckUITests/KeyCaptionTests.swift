import UIKit
import Testing
@testable import DeckUI

struct KeyCaptionTests {
    private func width(of word: String, at size: CGFloat) -> CGFloat {
        (word as NSString).size(withAttributes: [.font: UIFont.systemFont(ofSize: size, weight: .semibold)]).width
    }

    @Test(arguments: ["Screenshot", "Stream Downloads", "github.com"])
    func shrinksUntilTheWidestWordFits(caption: String) {
        let fit = KeyCaption.fit(caption, size: 10, weight: .semibold, width: 48, lines: 2)
        #expect(fit.size < 10)
        #expect(fit.lines == 2)
        for word in caption.split(separator: " ") {
            #expect(width(of: String(word), at: fit.size) <= 48)
        }
    }

    @Test(arguments: ["Join Call", "スクリーンショット撮影"])
    func keepsTheSizeWhenLinesCanBreakBetweenWords(caption: String) {
        #expect(KeyCaption.fit(caption, size: 10, weight: .semibold, width: 40, lines: 2) == (10, 2))
    }

    @Test func truncatesOnOneLineWhatCannotShrinkEnough() {
        #expect(KeyCaption.fit("Internationalization", size: 10, weight: .semibold, width: 30, lines: 2) == (KeyCaption.smallest, 1))
    }
}
