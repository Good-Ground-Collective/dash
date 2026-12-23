/// One objective read on its own: an initiative or an epic.
nonisolated enum Objective: Decodable, Sendable, Equatable {
    case initiative(InitiativeObjective)
    case epic(EpicObjective)

    private enum CodingKeys: String, CodingKey {
        case epics
    }

    /// Only the initiative shape carries `epics`, including for an epic listed
    /// as an initiative because it sits in none.
    init(from decoder: Decoder) throws {
        if try decoder.container(keyedBy: CodingKeys.self).contains(.epics) {
            self = .initiative(try InitiativeObjective(from: decoder))
        } else {
            self = .epic(try EpicObjective(from: decoder))
        }
    }
}
