import Foundation

/// What one initiative or epic shows in the list.
nonisolated struct ObjectiveRowModel: Identifiable, Equatable, Sendable {
    let id: String
    let title: String
    let priority: String?
    let due: ObjectiveDueLabel?
    let progress: ObjectiveProgressDisplay?
    let nextTicketTitle: String?

    init(_ summary: ObjectiveSummary, now: Date, timeZone: TimeZone) {
        id = summary.id
        title = summary.title
        priority = summary.priority?.value
        due = summary.dueDate.flatMap { ObjectiveDueLabel($0, now: now, timeZone: timeZone) }
        progress = ObjectiveProgressDisplay(summary.progress)
        nextTicketTitle = summary.nextTicket?.title
    }
}
