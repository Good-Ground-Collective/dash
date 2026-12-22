import Foundation
import OSLog

/// Removes the notifications a silent push names, then badges the icon with what is left waiting.
struct ClearPushHandler {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-clearing")

    let reconciler: NotificationReconciler
    /// Has to give up well within the 30 seconds iOS allows a silent push.
    let openItems: () async throws -> [NeedsYouItem]

    /// Does nothing for a push that names no notifications. The removal does not wait for the list, and a
    /// list that cannot be read leaves the badge as it is.
    func run(_ identifiers: [String]?) async {
        guard let identifiers else { return }
        reconciler.removeDelivered(identifiers)

        do {
            let items = try await openItems()
            await reconciler.showBadge(waitingCount: items.count(where: \.isCounted))
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Counting what is waiting failed: \(String(describing: error), privacy: .private)")
        }
    }
}
