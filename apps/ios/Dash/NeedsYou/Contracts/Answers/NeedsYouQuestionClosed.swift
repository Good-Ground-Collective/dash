import Foundation

/// The body of a 409 `QUESTION_CLOSED`: the question is no longer open.
/// `closed.outcome` tells "already answered" from "expired or withdrawn".
nonisolated struct NeedsYouQuestionClosed: Decodable, Sendable, Equatable {
    let statusCode: Int
    let code: String
    let error: String
    let message: String
    let closed: Closed

    nonisolated struct Closed: Decodable, Sendable, Equatable {
        nonisolated enum Outcome: String, Decodable, Sendable {
            case answered
            case withdrawn
            case cancelled
        }

        let outcome: Outcome
        let answeredIn: String?
        let answers: [ClosedAnswer]?
    }

    nonisolated struct ClosedAnswer: Decodable, Sendable, Equatable {
        let question: String
        let selected: [String]
        let other: String?
    }
}
