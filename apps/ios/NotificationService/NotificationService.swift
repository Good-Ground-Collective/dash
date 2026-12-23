import OSLog
import Synchronization
import UserNotifications

/// Adds a push's option buttons and thumbnail to its notification before iOS shows it.
final class NotificationService: UNNotificationServiceExtension {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-thumbnail")

    /// The extension's own defaults hold which question categories it added, oldest first.
    private static let historyKey = "questionCategoryHistory"

    private static let registrar = QuestionCategoryRegistrar(
        registeredCategories: { await UNUserNotificationCenter.current().notificationCategories() },
        setCategories: { UNUserNotificationCenter.current().setNotificationCategories($0) },
        loadHistory: { UserDefaults.standard.stringArray(forKey: historyKey) ?? [] },
        saveHistory: { UserDefaults.standard.set($0, forKey: historyKey) },
        pause: { try await Task.sleep(for: .milliseconds(50)) }
    )

    private let delivery = Mutex<NotificationDelivery?>(nil)

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        let origin = ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary)
        let thumbnail = origin?.thumbnailURL(in: request.content.userInfo)
        let options = AnswerOptions(userInfo: request.content.userInfo)

        /// Safe because UserNotifications hands both over for this extension to deliver from any thread,
        /// and only the `NotificationDelivery` made here touches them afterwards.
        nonisolated(unsafe) let handover = (content: request.content, contentHandler: contentHandler)
        let delivery = NotificationDelivery(content: handover.content, contentHandler: handover.contentHandler)
        self.delivery.withLock { $0 = delivery }

        if origin == nil {
            Self.logger.fault("Info.plist names no artifact origin")
        }
        delivery.deliver(
            withThumbnailAt: thumbnail,
            using: origin.map { ThumbnailDownload(origin: $0, session: ThumbnailDownload.makeSession()) },
            categorizedBy: options.map { options in { @Sendable in await Self.registrar.register(options) } }
        )
    }

    override func serviceExtensionTimeWillExpire() {
        delivery.withLock { $0 }?.deliver()
    }
}
