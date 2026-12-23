/// The body of `GET /objectives/:id/mission`.
nonisolated struct ObjectiveMissionResponse: Decodable, Sendable, Equatable {
    /// Nil when no mission has reported over the objective.
    let mission: ObjectiveMission?
}
