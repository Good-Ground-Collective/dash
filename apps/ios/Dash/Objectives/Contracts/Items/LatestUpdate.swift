import Foundation

/// The newest closing, merged pull request or comment under an objective.
nonisolated struct LatestUpdate: Decodable, Sendable, Equatable {
    let kind: String
    let occurredAt: Date
    let actor: String?
    let url: URL
    let ticket: Ticket

    nonisolated struct Ticket: Decodable, Sendable, Equatable {
        let id: String
        let title: String
    }
}
