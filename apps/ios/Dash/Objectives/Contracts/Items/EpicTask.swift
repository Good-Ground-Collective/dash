import Foundation

/// One task of an epic.
nonisolated struct EpicTask: Decodable, Sendable, Equatable {
    let id: String
    let title: String
    let url: URL
    let state: String
    /// The tracker's own name for the status.
    let statusName: String
    let stage: String
    let assignees: [String]
}
