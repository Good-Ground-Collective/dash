import Foundation
import OSLog
import UserNotifications

/// The notification that says an answer did not get through, so that it never fails silently.
nonisolated enum LocalFallbackNotice {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-actions")

    /// Tapping the notice opens the item when one is named. A later failure for the same item replaces
    /// the notice instead of adding another.
    static func request(for itemId: UUID?) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.body = String(localized: "Couldn't send. Open Dash to answer.")
        content.sound = .default
        content.userInfo = itemId.map { ["itemId": $0.uuidString] } ?? [:]
        let identifier = ["answer-failed", itemId?.uuidString].compactMap(\.self).joined(separator: "-")
        return UNNotificationRequest(identifier: identifier, content: content, trigger: nil)
    }

    static func post(for itemId: UUID?) async {
        do {
            try await UNUserNotificationCenter.current().add(request(for: itemId))
        } catch let error where error.isCancellation {
            return
        } catch {
            logger.error("Posting the fallback notice failed: \(String(describing: error), privacy: .private)")
        }
    }
}
