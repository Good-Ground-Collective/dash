import Foundation

/// The body of `POST /api/needs-you/:id/answer`: the question the person saw
/// and one entry per question, in order. A permission ask is answered with
/// `decision` instead, and Mission Control fills the entries.
nonisolated struct NeedsYouAnswerRequest: Codable, Sendable, Equatable {
    let questionId: UUID
    let answers: [NeedsYouAnswer]
    let decision: NeedsYouDecision?

    init(questionId: UUID, answers: [NeedsYouAnswer] = [], decision: NeedsYouDecision? = nil) {
        self.questionId = questionId
        self.answers = answers
        self.decision = decision
    }
}

/// What the person chose for one question: labels, free text, or both.
nonisolated struct NeedsYouAnswer: Codable, Sendable, Equatable {
    let selected: [String]
    let other: String?

    init(selected: [String], other: String? = nil) {
        self.selected = selected
        self.other = other
    }
}

/// The person's call on a permission ask. A note can only go with deny.
nonisolated struct NeedsYouDecision: Codable, Sendable, Equatable {
    nonisolated enum Behavior: String, Codable, Sendable {
        case allow
        case deny
    }

    let behavior: Behavior
    let note: String?

    init(behavior: Behavior, note: String? = nil) {
        self.behavior = behavior
        self.note = note
    }
}
