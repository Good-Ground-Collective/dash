/// The epic or initiative a mission runs over.
nonisolated struct MissionScope: Decodable, Sendable, Equatable {
    let kind: Kind
    let id: String
    let title: String

    nonisolated enum Kind: String, Decodable, Sendable {
        case epic
        case initiative
    }
}
