import Foundation
import OSLog
import Synchronization
import UserNotifications

/// Hands one push's content back to iOS exactly once: with its own category and thumbnail when those are
/// ready, and with whatever it has by then otherwise.
nonisolated final class NotificationDelivery: Sendable {
    private struct Pending {
        var content: UNNotificationContent
        let contentHandler: (UNNotificationContent) -> Void
        var preparation: Task<Void, Never>?
    }

    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-thumbnail")

    private let pending: Mutex<Pending?>

    init(
        content: sending UNNotificationContent,
        contentHandler: sending @escaping (UNNotificationContent) -> Void
    ) {
        pending = Mutex(Pending(content: content, contentHandler: contentHandler))
    }

    /// Delivers once `category` has answered and the thumbnail has been attached or has failed to
    /// download, or at once when there is neither to wait for. A `nil` category leaves the pushed one in
    /// place. Starts nothing after the first delivery.
    func deliver(
        withThumbnailAt url: URL?,
        using download: ThumbnailDownload?,
        categorizedBy category: (@Sendable () async -> String?)? = nil
    ) {
        let thumbnail = url.flatMap { url in download.map { (url: url, download: $0) } }
        guard thumbnail != nil || category != nil else {
            deliver()
            return
        }
        pending.withLock { pending in
            pending?.preparation = Task {
                if let category, let identifier = await category() {
                    categorize(as: identifier)
                }
                guard let thumbnail else {
                    deliver()
                    return
                }
                do {
                    deliver(attaching: try await thumbnail.download.attachment(from: thumbnail.url))
                } catch let error where error.isCancellation {
                    deliver()
                } catch {
                    Self.logger.error("Fetching a thumbnail failed: \(String(describing: error), privacy: .private)")
                    deliver()
                }
            }
        }
    }

    private func categorize(as identifier: String) {
        pending.withLock { pending in
            guard let content = pending?.content.mutableCopy() as? UNMutableNotificationContent else {
                return
            }
            content.categoryIdentifier = identifier
            pending?.content = content
        }
    }

    /// Delivers now with what there is and calls off any work still under way. Does nothing after the first delivery.
    func deliver(attaching attachment: sending UNNotificationAttachment? = nil) {
        guard let delivery = pending.withLock({ $0.take() }) else {
            return
        }
        delivery.preparation?.cancel()

        guard let attachment, let content = delivery.content.mutableCopy() as? UNMutableNotificationContent else {
            delivery.contentHandler(delivery.content)
            return
        }
        content.attachments = [attachment]
        delivery.contentHandler(content)
    }
}
