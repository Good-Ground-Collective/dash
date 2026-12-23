import Foundation

/// The latest mission snapshot over an objective.
nonisolated struct ObjectiveMission: Decodable, Sendable, Equatable {
    let sessionId: String
    let harness: String
    let repository: String?
    /// When the snapshot was taken.
    let reportedAt: Date
    /// When Mission Control received it.
    let receivedAt: Date
    let status: MissionStatus
    /// The latest stop asked for over the mission's session.
    let stop: MissionStop?
}
