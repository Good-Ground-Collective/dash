import Testing
import UserNotifications

@testable import Dash

struct QuestionCategoryAdditionTests {
    private func category(_ identifier: String) -> UNNotificationCategory {
        UNNotificationCategory(identifier: identifier, actions: [], intentIdentifiers: [])
    }

    private func questions(_ range: ClosedRange<Int>) -> [String] {
        range.map { "QSS.\($0)" }
    }

    private func addition(
        of identifier: String,
        to registered: [String],
        history: [String]
    ) -> QuestionCategoryAddition {
        QuestionCategoryAddition(of: category(identifier), to: Set(registered.map(category)), history: history)
    }

    private func identifiers(in addition: QuestionCategoryAddition) -> Set<String> {
        Set(addition.categories.map(\.identifier))
    }

    @Test func addsAMissingCategory() {
        let addition = addition(of: "QSS.new", to: ["NEEDS_YOU"], history: [])

        #expect(identifiers(in: addition) == ["NEEDS_YOU", "QSS.new"])
        #expect(addition.history == ["QSS.new"])
    }

    @Test func leavesARegisteredCategoryInItsPlace() {
        let addition = addition(of: "QSS.1", to: questions(1...2), history: questions(1...2))

        #expect(identifiers(in: addition) == ["QSS.1", "QSS.2"])
        #expect(addition.history == questions(1...2))
    }

    @Test func keepsTheThirtyTwoAddedMostRecentlyAndEveryFixedCategory() {
        let fixed = ["PERMISSION_ASK", "QUESTION_SINGLE_SELECT", "NEEDS_YOU"]

        let addition = addition(of: "QSS.33", to: fixed + questions(1...32), history: questions(1...32))

        #expect(identifiers(in: addition) == Set(fixed + questions(2...33)))
        #expect(addition.history == questions(2...33))
    }

    @Test func prunesAnUnrecordedCategoryBeforeARecordedOne() {
        let recorded = questions(1...31)

        let addition = addition(of: "QSS.new", to: recorded + ["QSS.unrecorded"], history: recorded)

        #expect(identifiers(in: addition) == Set(recorded + ["QSS.new"]))
    }

    @Test func forgetsCategoriesThatAreNoLongerRegistered() {
        let addition = addition(of: "QSS.new", to: ["QSS.2"], history: questions(1...2))

        #expect(addition.history == ["QSS.2", "QSS.new"])
    }
}
