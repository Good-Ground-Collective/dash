/// The body of `GET /objectives`: the person's objectives and the tracker
/// connections they were read from.
nonisolated struct Objectives: Decodable, Sendable, Equatable {
    let connections: [Connection]
    let initiatives: [InitiativeObjective]
}
