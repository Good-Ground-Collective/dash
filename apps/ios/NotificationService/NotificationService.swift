import OSLog
import Synchronization
import UserNotifications

/// Adds a push's thumbnail to its notification before iOS shows it.
final class NotificationService: UNNotificationServiceExtension {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-thumbnail")

    private let delivery = Mutex<NotificationDelivery?>(nil)

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        let origin = ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary)
        let thumbnail = origin?.thumbnailURL(in: request.content.userInfo)

        /// Safe because UserNotifications hands both over for this extension to deliver from any thread,
        /// and only the `NotificationDelivery` made here touches them afterwards.
        nonisolated(unsafe) let handover = (content: request.content, contentHandler: contentHandler)
        let delivery = NotificationDelivery(content: handover.content, contentHandler: handover.contentHandler)
        self.delivery.withLock { $0 = delivery }

        guard let origin else {
            Self.logger.fault("Info.plist names no artifact origin")
            delivery.deliver()
            return
        }
        delivery.deliver(
            withThumbnailAt: thumbnail,
            using: ThumbnailDownload(origin: origin, session: ThumbnailDownload.makeSession())
        )
    }

    override func serviceExtensionTimeWillExpire() {
        delivery.withLock { $0 }?.deliver()
    }
}
