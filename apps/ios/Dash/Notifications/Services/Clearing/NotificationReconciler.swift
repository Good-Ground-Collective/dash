import Foundation
import OSLog

/// Keeps Notification Center and the app's badge in step with what is still waiting.
struct NotificationReconciler {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-clearing")

    let deliveredNotifications: () async -> [DeliveredNotification]
    let removeDelivered: ([String]) -> Void
    let setBadgeCount: (Int) async throws -> Void

    /// The server pushes about nothing that is still open. Only a UUID identifier is a server push: the app's
    /// own notices and any other identifier it does not recognise are kept. A permission ask's push goes by
    /// its question, and every other by its item. One delivered after the list was asked for is kept,
    /// because the list may be too old to name it.
    nonisolated static func staleIdentifiers(
        among delivered: [DeliveredNotification],
        openItems: [NeedsYouItem],
        askedAt: Date
    ) -> [String] {
        let itemIds = openItems.compactMap(\.itemId)
        let questionIds = openItems.flatMap(\.openAsks).map(\.questionId)
        let liveIds = Set(itemIds + questionIds)

        return
            delivered
            .filter { $0.deliveredAt < askedAt }
            .map(\.identifier)
            .filter { identifier in
                UUID(uuidString: identifier).map { !liveIds.contains($0) } ?? false
            }
    }

    func removeStale(openItems: [NeedsYouItem], askedAt: Date) async {
        let delivered = await deliveredNotifications()
        removeDelivered(Self.staleIdentifiers(among: delivered, openItems: openItems, askedAt: askedAt))
    }

    func showBadge(waitingCount: Int) async {
        do {
            try await setBadgeCount(waitingCount)
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Setting the badge failed: \(String(describing: error), privacy: .private)")
        }
    }
}
