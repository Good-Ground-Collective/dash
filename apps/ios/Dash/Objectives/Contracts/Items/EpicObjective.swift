/// An epic of an initiative.
nonisolated struct EpicObjective: Decodable, Sendable, Equatable {
    let summary: ObjectiveSummary
    let tasks: EpicTasks
    let dueAfterInitiative: Bool

    private enum CodingKeys: String, CodingKey {
        case tasks
        case dueAfterInitiative
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        summary = try ObjectiveSummary(from: decoder)
        tasks = try container.decode(EpicTasks.self, forKey: .tasks)
        dueAfterInitiative = try container.decode(Bool.self, forKey: .dueAfterInitiative)
    }
}
