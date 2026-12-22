import Foundation

/// The reply being written to one ask: an entry per question, or a verdict on a permission.
nonisolated struct AnswerDraft: Equatable, Sendable {
    let questionId: UUID
    var questions: [QuestionDraft]
    /// Sent only when a permission is denied.
    var note = ""

    init(ask: NeedsYouAsk) {
        questionId = ask.questionId
        questions = ask.questions.map { QuestionDraft(question: $0) }
    }

    /// One entry per question, in the order asked.
    func answers() throws(AnswerDraftError) -> NeedsYouAnswerRequest {
        var entries: [NeedsYouAnswer] = []
        for question in questions {
            entries.append(try question.answer())
        }
        return NeedsYouAnswerRequest(questionId: questionId, reply: .answers(entries))
    }

    func allowance() -> NeedsYouAnswerRequest {
        NeedsYouAnswerRequest(questionId: questionId, reply: .decision(.allow))
    }

    func denial() throws(AnswerDraftError) -> NeedsYouAnswerRequest {
        let text = note.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.utf16.count <= AnswerLimits.freeText else {
            throw .noteTooLong
        }
        return NeedsYouAnswerRequest(questionId: questionId, reply: .decision(.deny(note: text.isEmpty ? nil : text)))
    }
}
