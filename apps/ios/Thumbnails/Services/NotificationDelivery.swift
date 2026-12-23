import Foundation
import OSLog
import Synchronization
import UserNotifications

/// Hands one push's content back to iOS exactly once: with its thumbnail when that arrives, and as it
/// came otherwise.
nonisolated final class NotificationDelivery: Sendable {
    private struct Pending {
        let content: UNNotificationContent
        let contentHandler: (UNNotificationContent) -> Void
        var download: Task<Void, Never>?
    }

    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-thumbnail")

    private let pending: Mutex<Pending?>

    init(
        content: sending UNNotificationContent,
        contentHandler: sending @escaping (UNNotificationContent) -> Void
    ) {
        pending = Mutex(Pending(content: content, contentHandler: contentHandler))
    }

    /// Delivers once the thumbnail has been attached or has failed to download, or at once when there
    /// is no thumbnail to fetch. Starts nothing after the first delivery.
    func deliver(withThumbnailAt url: URL?, using download: ThumbnailDownload) {
        guard let url else {
            deliver()
            return
        }
        pending.withLock { pending in
            pending?.download = Task {
                do {
                    deliver(attaching: try await download.attachment(from: url))
                } catch let error where error.isCancellation {
                    deliver()
                } catch {
                    Self.logger.error("Fetching a thumbnail failed: \(String(describing: error), privacy: .private)")
                    deliver()
                }
            }
        }
    }

    /// Delivers now with what there is and calls off any download. Does nothing after the first delivery.
    func deliver(attaching attachment: sending UNNotificationAttachment? = nil) {
        guard let delivery = pending.withLock({ $0.take() }) else {
            return
        }
        delivery.download?.cancel()

        guard let attachment, let content = delivery.content.mutableCopy() as? UNMutableNotificationContent else {
            delivery.contentHandler(delivery.content)
            return
        }
        content.attachments = [attachment]
        delivery.contentHandler(content)
    }
}
