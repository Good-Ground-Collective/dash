import Foundation
import UserNotifications

/// What the person asked for by acting on a notification.
nonisolated enum NotificationCommand: Equatable, Sendable {
    case answer(itemId: UUID, request: NeedsYouAnswerRequest)
    /// Show the item, or Home when there is none to show.
    case open(itemId: UUID?)
    /// An answer was asked for that cannot be put together, so the person has to give it in the app. It names the item when the
    /// notification did.
    case unsendable(itemId: UUID?)
    case ignore

    init(actionIdentifier: String, replyText: String?, payload: PushPayload) {
        if actionIdentifier == UNNotificationDefaultActionIdentifier {
            self = .open(itemId: payload.itemId)
            return
        }

        switch NotificationActionID(rawValue: actionIdentifier) {
        case .open: self = .open(itemId: payload.itemId)
        case .allow: self = Self.answering(payload, with: .decision(.allow))
        case .deny: self = Self.answering(payload, with: .decision(.deny(note: nil)))
        case .reply: self = Self.answering(payload, with: Self.freeText(replyText))
        case nil: self = .ignore
        }
    }

    private static func freeText(_ replyText: String?) -> NeedsYouAnswerRequest.Reply? {
        guard let text = replyText?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
            return nil
        }
        return .answers([NeedsYouAnswer(selected: [], other: text)])
    }

    private static func answering(_ payload: PushPayload, with reply: NeedsYouAnswerRequest.Reply?) -> Self {
        guard let itemId = payload.itemId, let questionId = payload.questionId, let reply else {
            return .unsendable(itemId: payload.itemId)
        }
        return .answer(itemId: itemId, request: NeedsYouAnswerRequest(questionId: questionId, reply: reply))
    }
}
