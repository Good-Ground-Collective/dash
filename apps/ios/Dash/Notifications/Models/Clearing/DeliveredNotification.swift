import Foundation
import UserNotifications

/// A notification still in Notification Center.
nonisolated struct DeliveredNotification: Equatable, Sendable {
    /// The notification's request identifier: a server push's collapse id, or the id of a notice the app posted
    /// itself.
    let identifier: String
    let deliveredAt: Date
}

nonisolated extension DeliveredNotification {
    init(_ notification: UNNotification) {
        self.init(identifier: notification.request.identifier, deliveredAt: notification.date)
    }
}
