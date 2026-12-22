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
