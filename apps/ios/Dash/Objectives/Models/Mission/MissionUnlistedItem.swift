/// A ticket whose action Dash does not know.
nonisolated struct MissionUnlistedItem: Identifiable, Sendable, Equatable {
    /// The ticket's id as flight-rules wrote it.
    let id: String
    let reference: String
    let title: String
    /// The action as flight-rules wrote it.
    let action: String
    let pullReference: String?
}
