import Foundation

/// The verdict being written on a permission ask.
nonisolated struct PermissionDraft: Equatable, Sendable {
    let questionId: UUID
    /// Sent only when the permission is denied.
    var note = ""

    init(ask: NeedsYouAsk) {
        questionId = ask.questionId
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
