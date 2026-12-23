/// How many tickets each bucket holds.
nonisolated struct MissionCounts: Decodable, Sendable, Equatable {
    let startable: Int
    let inFlight: Int
    let mergeable: Int
    let awaitingHuman: Int
    let blocked: Int
    let done: Int
}
