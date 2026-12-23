/// When an objective is due, and whether the tracker or Dash holds the date.
nonisolated struct DueDate: Decodable, Sendable, Equatable {
    /// A calendar day as `yyyy-MM-dd`, which names no instant or time zone.
    let value: String
    let source: String
}
