/// What one of an initiative's epics shows on the initiative's screen.
nonisolated struct ObjectiveEpicRowModel: Identifiable, Sendable, Equatable {
    let id: String
    let title: String
    let progress: ObjectiveProgressDisplay?

    init(_ epic: EpicObjective) {
        id = epic.summary.id
        title = epic.summary.title
        progress = ObjectiveProgressDisplay(epic.summary.progress)
    }
}
