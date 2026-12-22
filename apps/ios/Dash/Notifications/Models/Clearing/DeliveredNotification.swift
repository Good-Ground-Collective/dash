import Foundation
import UserNotifications

/// A notification still in Notification Center.
nonisolated struct DeliveredNotification: Equatable, Sendable {
    /// A push's collapse id, exactly as Mission Control sent it.
    let identifier: String
    let deliveredAt: Date
}

nonisolated extension DeliveredNotification {
    init(_ notification: UNNotification) {
        self.init(identifier: notification.request.identifier, deliveredAt: notification.date)
    }
}
