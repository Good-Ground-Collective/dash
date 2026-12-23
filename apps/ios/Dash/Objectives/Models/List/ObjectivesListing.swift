import Foundation

/// The objectives as the list shows them, with overdue days and stale syncs judged against one moment.
nonisolated struct ObjectivesListing: Equatable, Sendable {
    let entries: [ObjectiveListEntry]
    let connections: [ConnectionSyncStatus]
    /// Whether it is true to say that nothing is active. An empty list that a failed read or a failed tracker
    /// sync left behind does not show that.
    let showsEmptyState: Bool

    init(_ objectives: Objectives, hasFailed: Bool, now: Date, timeZone: TimeZone) {
        entries = objectives.initiatives.map { ObjectiveListEntry($0, now: now, timeZone: timeZone) }
        connections = objectives.connections.map { ConnectionSyncStatus($0, now: now) }
        showsEmptyState = entries.isEmpty && !hasFailed && connections.allSatisfy { $0.error == nil }
    }
}
