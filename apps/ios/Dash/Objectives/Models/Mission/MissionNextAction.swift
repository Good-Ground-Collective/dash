/// One thing the orchestrator will do by itself, and the tickets it will do it to.
nonisolated struct MissionNextAction: Identifiable, Sendable, Equatable {
    let action: MissionAction
    let label: String
    let steps: [Step]

    var id: MissionAction { action }

    nonisolated struct Step: Identifiable, Sendable, Equatable {
        /// The ticket's id.
        let id: String
        /// The verb and what it applies to, such as `Merge #813`.
        let text: String
        let title: String
    }
}
