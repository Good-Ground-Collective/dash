import Foundation

/// The answers being written to an ask's questions.
nonisolated struct QuestionsDraft: Equatable, Sendable {
    let questionId: UUID
    var questions: [QuestionDraft]

    init(ask: NeedsYouAsk) {
        questionId = ask.questionId
        questions = ask.questions.enumerated().map { QuestionDraft(question: $1, position: $0) }
    }

    /// Picks the option a variant stands for.
    mutating func choose(_ choice: ArtifactVariantChoice) {
        guard questions.indices.contains(choice.block) else { return }
        questions[choice.block].choose(choice.label)
    }

    /// One entry per question, in the order asked.
    func answers() throws(AnswerDraftError) -> NeedsYouAnswerRequest {
        var entries: [NeedsYouAnswer] = []
        for question in questions {
            entries.append(try question.answer())
        }
        return NeedsYouAnswerRequest(questionId: questionId, reply: .answers(entries))
    }
}
