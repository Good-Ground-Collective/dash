import Testing
import UserNotifications

@testable import Dash

struct NotificationCategoriesTests {
    private func actions(of category: String) throws -> [UNNotificationAction] {
        try #require(NotificationCategories.all.first { $0.identifier == category }).actions
    }

    @Test(arguments: [
        ("PERMISSION_ASK", ["ALLOW", "DENY"], ["Allow once", "Deny"]),
        ("QUESTION_SINGLE_SELECT", ["REPLY", "OPEN"], ["Reply", "Open"]),
        ("NEEDS_YOU", ["OPEN"], ["Open"]),
    ])
    func offersTheCategorysActions(category: String, identifiers: [String], titles: [String]) throws {
        let actions = try actions(of: category)

        #expect(actions.map(\.identifier) == identifiers)
        #expect(actions.map(\.title) == titles)
    }

    @Test func registeringReplacesTheFixedCategoriesAndKeepsTheQuestionsOnes() async throws {
        let store = CategoryStore(holding: ["QSS.1", "QSS.2", "NEEDS_YOU", "PERMISSION_ASK"])

        await NotificationCategories.register(reading: { store.categories }, writing: { store.set($0) })

        #expect(
            store.identifiers == ["QSS.1", "QSS.2", "PERMISSION_ASK", "QUESTION_SINGLE_SELECT", "NEEDS_YOU"]
        )
        #expect(store.categories.count == 5)
        #expect(store.writeCount == 1)
        let needsYou = try #require(store.categories.first { $0.identifier == "NEEDS_YOU" })
        #expect(needsYou.actions.map(\.identifier) == ["OPEN"])
    }

    @Test func answeringRequiresUnlockingAndOpenBringsTheAppForward() throws {
        let permission = try actions(of: "PERMISSION_ASK")
        let question = try actions(of: "QUESTION_SINGLE_SELECT")
        try #require(permission.count == 2 && question.count == 2)

        #expect(permission[0].options == [.authenticationRequired])
        #expect(permission[1].options == [.destructive, .authenticationRequired])
        #expect(question[0] is UNTextInputNotificationAction)
        #expect(question[0].options == [.authenticationRequired])
        #expect(question[1].options == [.foreground])
    }
}
