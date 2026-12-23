import UserNotifications
import os

/// Stands in for Notification Center's registered categories and the extension's record of the question
/// categories it added.
nonisolated final class CategoryStore: Sendable {
    private struct State {
        var categories: Set<UNNotificationCategory>
        var history: [String] = []
        var writes: [Set<UNNotificationCategory>] = []
    }

    /// Unchecked because a set of categories is shared as it is: a category is immutable once made.
    private let state: OSAllocatedUnfairLock<State>

    init(holding identifiers: [String] = []) {
        let categories = identifiers.map {
            UNNotificationCategory(identifier: $0, actions: [], intentIdentifiers: [])
        }
        state = OSAllocatedUnfairLock(uncheckedState: State(categories: Set(categories)))
    }

    var categories: Set<UNNotificationCategory> {
        state.withLockUnchecked { $0.categories }
    }

    var identifiers: Set<String> {
        Set(categories.map(\.identifier))
    }

    var history: [String] {
        state.withLock { $0.history }
    }

    var writeCount: Int {
        state.withLock { $0.writes.count }
    }

    func set(_ categories: Set<UNNotificationCategory>) {
        state.withLockUnchecked {
            $0.categories = categories
            $0.writes.append(categories)
        }
    }

    func save(history: [String]) {
        state.withLock { $0.history = history }
    }
}
