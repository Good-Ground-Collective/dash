import Foundation

extension InboxModel {
    /// Reads the list again, so that a tapped item opens with its current asks and the newest accepted
    /// version of their artifacts, then gives the path to it. `nil` when the wait was called off, so that
    /// the screen is left as it is.
    func refreshedPath(to itemId: UUID?) async -> [NeedsYouItem]? {
        await refresh()
        return Task.isCancelled ? nil : path(to: itemId)
    }

    /// The screens above Home that show the item: none when it is not on the list.
    func path(to itemId: UUID?) -> [NeedsYouItem] {
        guard let itemId, let item = items?.first(where: { $0.itemId == itemId }) else {
            return []
        }
        return [item]
    }
}
