import Foundation

/// The ticket to pick up next under an objective.
nonisolated struct NextTicket: Decodable, Sendable, Equatable {
    let id: String
    let title: String
    let url: URL
    let priority: String?
}
