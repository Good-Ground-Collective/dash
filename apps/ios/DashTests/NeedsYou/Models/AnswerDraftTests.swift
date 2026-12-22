import Testing

@testable import Dash

struct AnswerDraftTests {
    @Test func singleSelectKeepsTheLastChoice() throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-plain-question")
        var draft = AnswerDraft(ask: ask)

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
        var draft = AnswerDraft(ask: ask)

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

    @Test func refusesAQuestionLeftUnanswered() throws {
        let draft = AnswerDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-plain-question"))

        #expect(throws: AnswerDraftError.unanswered(header: draft.questions[0].question.header)) {
            try draft.answers()
        }
    }

    @Test func refusesFreeTextOverTheLimit() throws {
        var draft = AnswerDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-plain-question"))
        draft.questions[0].other = String(repeating: "a", count: 4001)

        #expect(throws: AnswerDraftError.otherTooLong(header: draft.questions[0].question.header)) {
            try draft.answers()
        }
    }

    @Test func allowNeverCarriesANote() throws {
        var draft = AnswerDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-permission-ask"))
        draft.note = "Only this once"

        #expect(draft.allowance().reply == .decision(.allow))
    }

    @Test(
        arguments: [
            ("", nil),
            ("   ", nil),
            (" Not that directory ", "Not that directory"),
        ] as [(String, String?)]
    )
    func denyCarriesTheNoteWhenThereIsOne(typed: String, sent: String?) throws {
        var draft = AnswerDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-permission-ask"))
        draft.note = typed

        #expect(try draft.denial().reply == .decision(.deny(note: sent)))
    }
}
