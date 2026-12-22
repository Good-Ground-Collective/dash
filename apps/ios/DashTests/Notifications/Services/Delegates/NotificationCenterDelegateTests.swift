import Foundation
import Testing
import UserNotifications

@testable import Dash

struct NotificationCenterDelegateTests {
    private let delegate = NotificationCenterDelegate(
        router: NotificationRouter(),
        actions: NotificationActionHandler(
            sendAnswer: { _, _ in },
            holdBackgroundTime: { {} },
            postFallbackNotice: { _ in },
            didAnswer: {},
            openItem: { _ in }
        )
    )

    @Test(arguments: [
        "userNotificationCenter:willPresentNotification:withCompletionHandler:",
        "userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:",
    ])
    func answersTheCallbacksIOSLooksFor(selector: String) {
        #expect(delegate.responds(to: NSSelectorFromString(selector)))
    }

    @Test func readsAnActionAgainstTheNotificationItWasTakenOn() throws {
        let userInfo = try PushSamples.userInfo(named: "question")

        let command = NotificationCenterDelegate.command(
            actionIdentifier: "REPLY",
            replyText: "Use cards",
            userInfo: userInfo
        )

        let itemId = try #require(UUID(uuidString: "a0000000-0000-4000-8000-000000000001"))
        let questionId = try #require(UUID(uuidString: "c0000000-0000-4000-8000-000000000001"))
        let request = NeedsYouAnswerRequest(
            questionId: questionId,
            reply: .answers([NeedsYouAnswer(selected: [], other: "Use cards")])
        )
        #expect(command == .answer(itemId: itemId, request: request))
    }

    @Test func anUnreadableNotificationStillOpensHome() {
        let command = NotificationCenterDelegate.command(
            actionIdentifier: UNNotificationDefaultActionIdentifier,
            replyText: nil,
            userInfo: ["itemId": Date()]
        )

        #expect(command == .open(itemId: nil))
    }
}
