import Foundation
import Testing

@testable import Dash

struct ArtifactVariantChoiceTests {
    private let drafts: [QuestionDraft]

    init() throws {
        var answers = QuestionsDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-multi-select-artifacts"))
        answers.questions[0].toggle("Dense table")
        drafts = answers.questions
    }

    @Test func isPickedWhenItsQuestionHasTheOptionSelected() {
        let choice = ArtifactVariantChoice(block: 0, label: "Dense table", isRecommended: true)

        #expect(choice.isPicked(in: drafts))
    }

    @Test func isNotPickedWhenItsQuestionHasTheOptionUnselected() {
        let choice = ArtifactVariantChoice(block: 0, label: "Grouped by bench", isRecommended: false)

        #expect(!choice.isPicked(in: drafts))
    }

    @Test func isNotPickedWhenThereIsNoDraftForItsQuestion() {
        let choice = ArtifactVariantChoice(block: drafts.count, label: "Dense table", isRecommended: true)

        #expect(!choice.isPicked(in: drafts))
    }
}
