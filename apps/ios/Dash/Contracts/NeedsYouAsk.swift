import Foundation

/// An open question an agent asked through its mailbox. A permission ask
/// carries `permission`, and is answered with a decision.
nonisolated struct NeedsYouAsk: Codable, Sendable, Equatable {
    let questionId: UUID
    let openedAt: Date
    let context: String
    let links: NeedsYouAskLinks?
    let actions: [NeedsYouAskAction]?
    let questions: [NeedsYouQuestion]
    let blocking: Bool
    let permission: NeedsYouPermission?
    let artifacts: [NeedsYouAskArtifact]?
}

/// Where the question comes from.
nonisolated struct NeedsYouAskLinks: Codable, Sendable, Equatable {
    let repository: String?
    let branch: String?
    let ticket: String?
    let epic: String?
    let initiative: String?
    let pullRequest: String?
}

/// A page the person is asked to open before answering.
nonisolated struct NeedsYouAskAction: Codable, Sendable, Equatable {
    let label: String
    let url: URL
}
