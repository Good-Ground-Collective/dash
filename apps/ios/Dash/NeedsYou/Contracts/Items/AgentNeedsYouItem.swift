import Foundation

/// An agent waiting on a person: `needs_input`, or `stopped_responding` for a
/// session the watchdog marked lost.
nonisolated struct AgentNeedsYouItem: Decodable, Sendable, Equatable {
    let id: UUID
    let reportedBy: UUID
    let sessionId: String
    let agentId: String?
    let question: NeedsYouQuestionSummary?
    let asks: [NeedsYouAsk]
    let `where`: NeedsYouWhere?
    let sessionSummary: NeedsYouSessionSummary?
    let openedAt: Date
    let resolvedAt: Date?

    private enum CodingKeys: String, CodingKey {
        case id
        case reportedBy
        case sessionId
        case agentId
        case question
        case asks
        case `where`
        case sessionSummary
        case openedAt
        case resolvedAt
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(UUID.self, forKey: .id)
        reportedBy = try container.decode(UUID.self, forKey: .reportedBy)
        sessionId = try container.decode(String.self, forKey: .sessionId)
        agentId = try container.decodeIfPresent(String.self, forKey: .agentId)
        question = try container.decodeIfPresent(NeedsYouQuestionSummary.self, forKey: .question)
        asks = try container.decodeIfPresent([NeedsYouAsk].self, forKey: .asks) ?? []
        `where` = try container.decodeIfPresent(NeedsYouWhere.self, forKey: .where)
        sessionSummary = try container.decodeIfPresent(NeedsYouSessionSummary.self, forKey: .sessionSummary)
        openedAt = try container.decode(Date.self, forKey: .openedAt)
        resolvedAt = try container.decodeIfPresent(Date.self, forKey: .resolvedAt)
    }
}
