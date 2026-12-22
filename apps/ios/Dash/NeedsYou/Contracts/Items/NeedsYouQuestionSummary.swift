import Foundation

/// The question exactly as the agent sent it, shown when no ask is open.
nonisolated struct NeedsYouQuestionSummary: Decodable, Sendable, Equatable {
    let text: String
    let options: [NeedsYouQuestionSummaryOption]?
}

nonisolated struct NeedsYouQuestionSummaryOption: Decodable, Sendable, Equatable {
    let label: String
    let description: String?
}
