import Foundation

/// GitHub or Jira text that names the person and needs them.
nonisolated struct MentionNeedsYouItem: Codable, Sendable, Equatable {
    let id: UUID
    let mention: Mention
    let openedAt: Date
    let resolvedAt: Date?

    nonisolated struct Mention: Codable, Sendable, Equatable {
        let provider: String
        let externalId: String
        let author: String
        let excerpt: String
        let url: URL
        let subject: String
        let urgency: Int
    }
}
