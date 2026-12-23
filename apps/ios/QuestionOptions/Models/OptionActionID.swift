import Foundation

/// The identifier of one option's button, `QSS.<questionId>.<index>`. It names the question because iOS
/// requires action identifiers to be unique across categories.
nonisolated struct OptionActionID: Equatable, Sendable {
    let questionId: UUID
    /// Indexes `AnswerOptions.labels`, and is checked against the labels the push carries on a tap.
    let index: Int

    var rawValue: String {
        "\(QuestionCategory.identifier(for: questionId)).\(index)"
    }
}

nonisolated extension OptionActionID {
    /// `nil` for any identifier that is not an option's button.
    init?(rawValue: String) {
        guard QuestionCategory.isQuestionCategory(rawValue) else {
            return nil
        }
        let parts = rawValue.dropFirst(QuestionCategory.prefix.count)
            .split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 2, let questionId = UUID(uuidString: String(parts[0])), let index = Int(parts[1]) else {
            return nil
        }
        self.init(questionId: questionId, index: index)
    }
}
