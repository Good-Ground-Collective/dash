/// A ticket that waits on the reader.
nonisolated struct MissionWaiting: Identifiable, Sendable, Equatable {
    /// The ticket's id as flight-rules wrote it, which stays unique when two repositories share a number.
    let id: String
    let reference: String
    let title: String
    /// Why it waits, one per reason flight-rules reported.
    let reasons: [String]
}
