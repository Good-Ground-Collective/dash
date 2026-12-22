import Foundation

@testable import Dash

/// Stands in for Notification Center and the app icon: holds what is delivered, and records what is
/// removed and badged.
final class NotificationCenterLog {
    var delivered: [DeliveredNotification] = []
    private(set) var removed: [[String]] = []
    private(set) var badgeCounts: [Int] = []

    var reconciler: NotificationReconciler {
        NotificationReconciler(
            deliveredNotifications: { self.delivered },
            removeDelivered: { self.removed.append($0) },
            setBadgeCount: { self.badgeCounts.append($0) }
        )
    }
}
