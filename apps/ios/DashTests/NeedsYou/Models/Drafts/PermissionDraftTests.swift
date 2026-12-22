import Testing

@testable import Dash

struct PermissionDraftTests {
    @Test func allowNeverCarriesANote() throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-permission-ask")
        var draft = PermissionDraft(questionId: ask.questionId, permission: try #require(ask.permission))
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
        let ask = try NeedsYouFixtures.ask(named: "needs-input-permission-ask")
        var draft = PermissionDraft(questionId: ask.questionId, permission: try #require(ask.permission))
        draft.note = typed

        #expect(try draft.denial().reply == .decision(.deny(note: sent)))
    }
}
