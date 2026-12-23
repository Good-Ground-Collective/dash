import Foundation

/// A top-level row and the epic rows nested beneath it, in Mission Control's order.
nonisolated struct ObjectiveListEntry: Identifiable, Equatable, Sendable {
    let row: ObjectiveRowModel
    /// Empty for a standalone epic, which is listed as an initiative because it sits in none.
    let epics: [ObjectiveRowModel]

    var id: String { row.id }

    init(_ initiative: InitiativeObjective, now: Date, timeZone: TimeZone) {
        row = ObjectiveRowModel(initiative.summary, now: now, timeZone: timeZone)
        epics =
            initiative.standalone
            ? []
            : initiative.epics.map { ObjectiveRowModel($0.summary, now: now, timeZone: timeZone) }
    }
}
