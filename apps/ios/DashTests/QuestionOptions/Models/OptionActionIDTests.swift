import Foundation
import Testing

@testable import Dash

struct OptionActionIDTests {
    @Test func readsBackTheQuestionAndPosition() {
        let action = OptionActionID(questionId: UUID(), index: 3)

        #expect(OptionActionID(rawValue: action.rawValue) == action)
    }

    @Test(arguments: [
        "REPLY",
        "QSS.",
        "QSS.c0000000-0000-4000-8000-000000000001",
        "QSS.not-a-question.0",
        "QSS.c0000000-0000-4000-8000-000000000001.first",
        "QSS.c0000000-0000-4000-8000-000000000001.0.1",
    ])
    func readsNothingFromAnotherIdentifier(identifier: String) {
        #expect(OptionActionID(rawValue: identifier) == nil)
    }
}
