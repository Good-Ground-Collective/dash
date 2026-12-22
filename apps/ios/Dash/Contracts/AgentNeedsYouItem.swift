import Foundation

/// An agent waiting on a person: `needs_input`, or `stopped_responding` for a
/// session the watchdog marked lost.
nonisolated struct AgentNeedsYouItem: Codable, Sendable, Equatable {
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

/// The question exactly as the agent sent it, shown when no ask is open.
nonisolated struct NeedsYouQuestionSummary: Codable, Sendable, Equatable {
    let text: String
    let options: [NeedsYouQuestionSummaryOption]?
}

nonisolated struct NeedsYouQuestionSummaryOption: Codable, Sendable, Equatable {
    let label: String
    let description: String?
}

/// Where the item's agent is running.
nonisolated struct NeedsYouWhere: Codable, Sendable, Equatable {
    let harness: String
    let machine: String?
    let benchId: String?
    let reporterName: String
    let hue: String
}

/// What the session last said.
nonisolated struct NeedsYouSessionSummary: Codable, Sendable, Equatable {
    let text: String
    let shortText: String?
}
