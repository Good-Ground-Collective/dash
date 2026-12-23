/// An initiative, or an epic listed as one because it sits in no initiative.
nonisolated struct InitiativeObjective: Decodable, Sendable, Equatable {
    let summary: ObjectiveSummary
    let epics: [EpicObjective]
    /// The tasks of a standalone epic; empty for an initiative.
    let tasks: EpicTasks
    let standalone: Bool

    private enum CodingKeys: String, CodingKey {
        case epics
        case tasks
        case standalone
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        summary = try ObjectiveSummary(from: decoder)
        epics = try container.decode([EpicObjective].self, forKey: .epics)
        tasks = try container.decode(EpicTasks.self, forKey: .tasks)
        standalone = try container.decode(Bool.self, forKey: .standalone)
    }
}
