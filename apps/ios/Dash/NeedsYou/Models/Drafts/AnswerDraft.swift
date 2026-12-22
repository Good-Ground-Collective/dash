/// The reply being written to one ask: answers to its questions, or a verdict on a permission.
nonisolated enum AnswerDraft: Equatable, Sendable {
    case questions(QuestionsDraft)
    case permission(PermissionDraft)

    init(ask: NeedsYouAsk) {
        if let permission = ask.permission {
            self = .permission(PermissionDraft(questionId: ask.questionId, permission: permission))
        } else {
            self = .questions(QuestionsDraft(ask: ask))
        }
    }
}
