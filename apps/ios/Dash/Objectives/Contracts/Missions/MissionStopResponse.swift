import Foundation

/// The body of `POST /objectives/:id/mission/stop`.
nonisolated struct MissionStopResponse: Decodable, Sendable, Equatable {
    /// The pending request: the new one, or the one already waiting.
    let stop: Pending

    nonisolated struct Pending: Decodable, Sendable, Equatable {
        let requestedAt: Date
    }
}
