import Foundation
import Testing
import UserNotifications

@testable import Dash

struct NotificationCommandTests {
    private let itemId = UUID()
    private let questionId = UUID()

    private var payload: PushPayload {
        PushPayload(itemId: itemId, questionId: questionId, kind: "needs_input", url: nil, answer: nil)
    }

    private func body(of command: NotificationCommand) throws -> NSDictionary {
        guard case .answer(let answered, let request) = command else {
            throw NotAnAnswer()
        }
        #expect(answered == itemId)
        let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(request))
        return try #require(object as? NSDictionary)
    }

    @Test(arguments: [("ALLOW", "allow"), ("DENY", "deny")])
    func permissionActionsSendADecision(action: String, behavior: String) throws {
        let command = NotificationCommand(actionIdentifier: action, replyText: nil, payload: payload)

        let expected: NSDictionary = [
            "questionId": questionId.uuidString,
            "answers": [Any](),
            "decision": ["behavior": behavior],
        ]
        #expect(try body(of: command) == expected)
    }

    @Test func replySendsFreeTextWithNothingSelected() throws {
        let command = NotificationCommand(actionIdentifier: "REPLY", replyText: " Use cards ", payload: payload)

        let expected: NSDictionary = [
            "questionId": questionId.uuidString,
            "answers": [["selected": [Any](), "other": "Use cards"]],
        ]
        #expect(try body(of: command) == expected)
    }

    private func optionPayload(itemId: UUID?) throws -> PushPayload {
        PushPayload(
            itemId: itemId,
            questionId: questionId,
            kind: "needs_input",
            url: nil,
            answer: try AnswerOptions.stub(questionId: questionId, labels: ["Table", "Cards"])
        )
    }

    @Test(arguments: [(0, "Table"), (1, "Cards")])
    func anOptionSendsItsLabelFromTheNotification(index: Int, label: String) throws {
        let command = NotificationCommand(
            actionIdentifier: OptionActionID(questionId: questionId, index: index).rawValue,
            replyText: nil,
            payload: try optionPayload(itemId: itemId)
        )

        let expected: NSDictionary = [
            "questionId": questionId.uuidString,
            "answers": [["selected": [label]]],
        ]
        #expect(try body(of: command) == expected)
    }

    @Test(arguments: [-1, 2])
    func anOptionOutOfRangeSendsNothing(index: Int) throws {
        let command = NotificationCommand(
            actionIdentifier: OptionActionID(questionId: questionId, index: index).rawValue,
            replyText: nil,
            payload: try optionPayload(itemId: itemId)
        )

        #expect(command == .unmatchedOption(itemId: itemId))
    }

    @Test func anOptionForAnotherQuestionSendsNothing() throws {
        let command = NotificationCommand(
            actionIdentifier: OptionActionID(questionId: UUID(), index: 0).rawValue,
            replyText: nil,
            payload: try optionPayload(itemId: itemId)
        )

        #expect(command == .unmatchedOption(itemId: itemId))
    }

    @Test func anOptionOnANotificationWithoutOptionsSendsNothing() {
        let command = NotificationCommand(
            actionIdentifier: OptionActionID(questionId: questionId, index: 0).rawValue,
            replyText: nil,
            payload: payload
        )

        #expect(command == .unmatchedOption(itemId: itemId))
    }

    @Test func anOptionOnANotificationWithoutAnItemSendsNothing() throws {
        let command = NotificationCommand(
            actionIdentifier: OptionActionID(questionId: questionId, index: 0).rawValue,
            replyText: nil,
            payload: try optionPayload(itemId: nil)
        )

        #expect(command == .unmatchedOption(itemId: nil))
    }

    @Test(arguments: [UNNotificationDefaultActionIdentifier, "OPEN"])
    func tappingAndOpenShowTheItem(action: String) {
        let command = NotificationCommand(actionIdentifier: action, replyText: nil, payload: payload)

        #expect(command == .open(itemId: itemId))
    }

    @Test func tappingAPushThatNamesNoItemOpensHome() {
        let command = NotificationCommand(
            actionIdentifier: UNNotificationDefaultActionIdentifier,
            replyText: nil,
            payload: .empty
        )

        #expect(command == .open(itemId: nil))
    }

    @Test(arguments: ["ALLOW", "DENY", "REPLY"])
    func anAnswerWithNoQuestionCannotBeSent(action: String) {
        let command = NotificationCommand(actionIdentifier: action, replyText: "Yes", payload: .empty)

        #expect(command == .unsendable(itemId: nil))
    }

    @Test(arguments: [nil, "", "  \n"])
    func aBlankReplyCannotBeSent(text: String?) {
        let command = NotificationCommand(actionIdentifier: "REPLY", replyText: text, payload: payload)

        #expect(command == .unsendable(itemId: itemId))
    }

    @Test func dismissingDoesNothing() {
        let command = NotificationCommand(
            actionIdentifier: UNNotificationDismissActionIdentifier,
            replyText: nil,
            payload: payload
        )

        #expect(command == .ignore)
    }

    private struct NotAnAnswer: Error {}
}
