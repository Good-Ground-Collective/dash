import OSLog
import UserNotifications

/// Receives what iOS reports about notifications: one arriving while the app is open, and the person
/// acting on one.
final class NotificationCenterDelegate: NSObject, UNUserNotificationCenterDelegate {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-actions")

    private let router: NotificationRouter
    private let actions: NotificationActionHandler

    init(router: NotificationRouter, actions: NotificationActionHandler) {
        self.router = router
        self.actions = actions
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        router.noteInboxChanged()
        return [.banner, .sound, .list]
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse
    ) async {
        await actions.run(
            NotificationCommand(
                actionIdentifier: response.actionIdentifier,
                replyText: (response as? UNTextInputNotificationResponse)?.userText,
                payload: payload(of: response.notification)
            )
        )
    }

    private func payload(of notification: UNNotification) -> PushPayload {
        do {
            return try PushPayload(userInfo: notification.request.content.userInfo)
        } catch {
            Self.logger.error("Reading a notification failed: \(String(describing: error), privacy: .private)")
            return .empty
        }
    }
}
