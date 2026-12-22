import Testing

@testable import Dash

struct AnswerDraftTests {
    @Test func draftsAnswersForQuestions() throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-plain-question")

        #expect(AnswerDraft(ask: ask) == .questions(QuestionsDraft(ask: ask)))
    }

    @Test func draftsAVerdictForAPermission() throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-permission-ask")

        #expect(AnswerDraft(ask: ask) == .permission(PermissionDraft(ask: ask)))
    }
}
