import Foundation
import OSLog
import UserNotifications

/// The notification that says an answer did not get through, so that it never fails silently.
nonisolated enum LocalFallbackNotice {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-actions")

    static var request: UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.body = String(localized: "Couldn't send. Open Dash to answer.")
        content.sound = .default
        return UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
    }

    static func post() async {
        do {
            try await UNUserNotificationCenter.current().add(request)
        } catch let error where error.isCancellation {
            return
        } catch {
            logger.error("Posting the fallback notice failed: \(String(describing: error), privacy: .private)")
        }
    }
}
