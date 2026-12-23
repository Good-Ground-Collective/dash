/// An objective's priority, such as `P1`, and whether the tracker or Dash holds it.
nonisolated struct Priority: Decodable, Sendable, Equatable {
    let value: String
    let source: String
}
