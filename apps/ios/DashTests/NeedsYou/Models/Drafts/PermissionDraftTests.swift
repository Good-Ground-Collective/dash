import Testing

@testable import Dash

struct PermissionDraftTests {
    @Test func allowNeverCarriesANote() throws {
        var draft = PermissionDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-permission-ask"))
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
        var draft = PermissionDraft(ask: try NeedsYouFixtures.ask(named: "needs-input-permission-ask"))
        draft.note = typed

        #expect(try draft.denial().reply == .decision(.deny(note: sent)))
    }
}
