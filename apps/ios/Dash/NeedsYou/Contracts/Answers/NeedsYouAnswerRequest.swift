import Foundation

/// The body of `POST /api/needs-you/:id/answer`: the question the person saw
/// and their reply to it.
nonisolated struct NeedsYouAnswerRequest: Encodable, Sendable, Equatable {
    let questionId: UUID
    let reply: Reply

    /// An ask is answered question by question, a permission ask with a decision.
    nonisolated enum Reply: Sendable, Equatable {
        /// One entry per question, in order.
        case answers([NeedsYouAnswer])
        case decision(NeedsYouDecision)
    }

    private enum CodingKeys: String, CodingKey {
        case questionId
        case answers
        case decision
    }

    /// Sends a decision beside an empty `answers`, which Mission Control fills.
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(questionId, forKey: .questionId)

        switch reply {
        case .answers(let answers):
            try container.encode(answers, forKey: .answers)
        case .decision(let decision):
            try container.encode([NeedsYouAnswer](), forKey: .answers)
            try container.encode(decision, forKey: .decision)
        }
    }
}

/// What the person chose for one question: labels, free text, or both.
nonisolated struct NeedsYouAnswer: Encodable, Sendable, Equatable {
    let selected: [String]
    let other: String?

    init(selected: [String], other: String? = nil) {
        self.selected = selected
        self.other = other
    }
}
