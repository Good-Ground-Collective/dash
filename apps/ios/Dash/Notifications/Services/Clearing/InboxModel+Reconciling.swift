import Foundation

extension InboxModel {
    /// Reads the list again and, only when that works, removes the server pushes it no longer backs and
    /// badges the icon with the header's count. The app's own notices stay.
    func refresh(reconciling reconciler: NotificationReconciler) async {
        let askedAt = Date.now
        guard let openItems = await refreshedItems() else { return }
        await reconciler.removeStale(openItems: openItems, askedAt: askedAt)
        await reconciler.showBadge(waitingCount: waitingCount)
    }
}
