import OSLog
import UserNotifications

/// Receives what iOS reports about notifications: one arriving while the app is open, and the person
/// acting on one.
///
/// iOS may call these off the main actor, and its completion handlers are expected on the main thread.
/// They take the completion handler form and call the handler from the main actor, because a
/// `nonisolated` `async` implementation calls it off the main thread even after hopping to the main
/// actor inside. Each reads what it needs from the notification first, since the notification itself
/// cannot cross to the main actor.
final class NotificationCenterDelegate: NSObject, UNUserNotificationCenterDelegate {
    private nonisolated static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-actions")

    private let router: NotificationRouter
    private let actions: NotificationActionHandler

    init(router: NotificationRouter, actions: NotificationActionHandler) {
        self.router = router
        self.actions = actions
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void
    ) {
        Task { @MainActor in
            router.noteInboxChanged()
            completionHandler([.banner, .sound, .list])
        }
    }

    /// The completion handler waits for the answer to be sent, so iOS keeps the app running until then.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping @Sendable () -> Void
    ) {
        let command = Self.command(
            actionIdentifier: response.actionIdentifier,
            replyText: (response as? UNTextInputNotificationResponse)?.userText,
            userInfo: response.notification.request.content.userInfo
        )
        Task { @MainActor in
            await actions.run(command)
            completionHandler()
        }
    }

    nonisolated static func command(
        actionIdentifier: String,
        replyText: String?,
        userInfo: [AnyHashable: Any]
    ) -> NotificationCommand {
        NotificationCommand(
            actionIdentifier: actionIdentifier,
            replyText: replyText,
            payload: payload(from: userInfo)
        )
    }

    private nonisolated static func payload(from userInfo: [AnyHashable: Any]) -> PushPayload {
        do {
            return try PushPayload(userInfo: userInfo)
        } catch {
            logger.error("Reading a notification failed: \(String(describing: error), privacy: .private)")
            return .empty
        }
    }
}
