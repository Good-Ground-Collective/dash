/// Where a mission stands: every ticket is in exactly one of the six buckets.
nonisolated struct MissionStatus: Decodable, Sendable, Equatable {
    let scope: MissionScope
    let epicInFlight: String?
    let complete: Bool
    /// The actions an agent will carry out by itself.
    let next: [String]
    let counts: MissionCounts
    let startable: [MissionItem]
    let inFlight: [MissionItem]
    let mergeable: [MissionItem]
    let awaitingHuman: [MissionItem]
    let blocked: [MissionItem]
    let done: [MissionItem]
}
