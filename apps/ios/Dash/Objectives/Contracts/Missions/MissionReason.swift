/// One reason a ticket sits in its bucket.
nonisolated struct MissionReason: Decodable, Sendable, Equatable {
    let code: String
    let detail: String
}
