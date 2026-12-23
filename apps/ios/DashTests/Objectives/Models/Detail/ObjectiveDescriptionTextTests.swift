import Foundation
import Testing

@testable import Dash

struct ObjectiveDescriptionTextTests {
    @Test func keepsEachBlockOnItsOwnLine() {
        let text = ObjectiveDescriptionText.attributed(
            from: "## Launch\n\nShip it.\n\n- Invoices\n- Receipts\n\n1. First\n2. Second"
        )

        #expect(String(text.characters) == "Launch\n\nShip it.\n\n• Invoices\n• Receipts\n\n1. First\n2. Second")
    }

    @Test(
        arguments: [
            ("https://example.com", true),
            ("mailto:ada@example.com", true),
            ("tel:5550100", false),
            ("javascript:alert(1)", false),
        ]
    )
    func linksOnlyToTheWebAndMail(address: String, isLinked: Bool) {
        let text = ObjectiveDescriptionText.attributed(from: "[the plan](\(address))")

        #expect(text.runs.contains { $0.link != nil } == isLinked)
    }
}
