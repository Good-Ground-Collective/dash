import Foundation

/// The body of a 409 `QUESTION_CLOSED`: the question is no longer open.
/// `closed.outcome` tells "already answered" from "expired or withdrawn".
nonisolated struct NeedsYouQuestionClosed: Codable, Sendable, Equatable {
    let statusCode: Int
    let code: String
    let error: String
    let message: String
    let closed: Closed

    nonisolated struct Closed: Codable, Sendable, Equatable {
        nonisolated enum Outcome: String, Codable, Sendable {
            case answered
            case withdrawn
            case cancelled
        }

        let outcome: Outcome
        let answeredIn: String?
        let answers: [ClosedAnswer]?
    }

    nonisolated struct ClosedAnswer: Codable, Sendable, Equatable {
        let question: String
        let selected: [String]
        let other: String?
    }
}
