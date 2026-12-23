import Foundation
import Testing

@testable import Dash

struct QuestionsDraftTests {
    @Test func singleSelectKeepsTheLastChoice() throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-plain-question")
        var draft = QuestionsDraft(ask: ask)

        draft.questions[0].toggle("Table")
        draft.questions[0].toggle("Cards")
        draft.questions[0].toggle("Not offered")

        #expect(
            try draft.answers()
                == NeedsYouAnswerRequest(
                    questionId: ask.questionId,
                    reply: .answers([NeedsYouAnswer(selected: ["Cards"])])
                )
        )
    }

    @Test func sendsOneEntryPerQuestionWithMultiSelectInOfferedOrder() throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-multi-select-artifacts")
        var draft = QuestionsDraft(ask: ask)

        draft.questions[0].toggle("Grouped by bench")
        draft.questions[0].toggle("Dense table")
        draft.questions[1].other = "  High contrast \n"

        #expect(
            try draft.answers().reply
                == .answers([
                    NeedsYouAnswer(selected: ["Dense table", "Grouped by bench"]),
                    NeedsYouAnswer(selected: [], other: "High contrast"),
                ])
        )
    }

    @Test func choosingAVariantsOptionNeverUnpicksItAndKeepsOtherPicks() throws {
        var draft = QuestionsDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-multi-select-artifacts"))
        draft.questions[0].toggle("Grouped by bench")
        let dense = ArtifactVariantChoice(block: 0, label: "Dense table", isRecommended: true)

        draft.choose(dense)
        draft.choose(dense)

        #expect(draft.questions[0].selected == ["Dense table", "Grouped by bench"])
    }

    @Test func choosingOnASingleSelectQuestionReplacesThePickAndTheTypedAnswer() throws {
        var draft = QuestionsDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-plain-question"))
        draft.questions[0].toggle("Table")
        draft.questions[0].other = "Something else"

        draft.choose(ArtifactVariantChoice(block: 0, label: "Cards", isRecommended: false))

        #expect(try draft.questions[0].answer() == NeedsYouAnswer(selected: ["Cards"]))
    }

    @Test func refusesAQuestionLeftUnanswered() throws {
        let draft = QuestionsDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-plain-question"))

        #expect(throws: AnswerDraftError.unanswered(header: draft.questions[0].question.header)) {
            try draft.answers()
        }
    }

    @Test func refusesFreeTextOverTheLimit() throws {
        var draft = QuestionsDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-plain-question"))
        draft.questions[0].other = String(repeating: "a", count: 4001)

        #expect(throws: AnswerDraftError.otherTooLong(header: draft.questions[0].question.header)) {
            try draft.answers()
        }
    }

    @Test func tellsApartQuestionsThatReadAlikeWhenJoined() throws {
        let body = """
            {"questionId":"c0000000-0000-4000-8000-000000000009","openedAt":"2026-11-27T09:30:00Z",
             "context":"Two questions","blocking":true,
             "questions":[{"header":"ab","question":"c","options":[]},{"header":"a","question":"bc","options":[]}]}
            """
        let ask = try JSONDecoder.missionControl.decode(NeedsYouAsk.self, from: Data(body.utf8))

        let ids = QuestionsDraft(ask: ask).questions.map(\.id)

        #expect(Set(ids).count == 2)
    }
}
