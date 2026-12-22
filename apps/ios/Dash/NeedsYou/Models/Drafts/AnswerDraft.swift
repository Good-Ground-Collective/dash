/// The reply being written to one ask: answers to its questions, or a verdict on a permission.
nonisolated enum AnswerDraft: Equatable, Sendable {
    case questions(QuestionsDraft)
    case permission(PermissionDraft)

    init(ask: NeedsYouAsk) {
        self = ask.permission == nil ? .questions(QuestionsDraft(ask: ask)) : .permission(PermissionDraft(ask: ask))
    }
}
