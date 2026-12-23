/// The body of `GET /objectives/:id`.
nonisolated struct ObjectiveResponse: Decodable, Sendable, Equatable {
    let objective: Objective
    /// The connection the objective was read from, when Mission Control still has it.
    let connection: Connection?
}
