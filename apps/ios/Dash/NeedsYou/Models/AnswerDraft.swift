/// The reply being written to one ask: answers to its questions, or a verdict on a permission.
nonisolated enum AnswerDraft: Equatable, Sendable {
    case questions(QuestionsDraft)
    case permission(PermissionDraft)

    init(ask: NeedsYouAsk) {
        self = ask.permission == nil ? .questions(QuestionsDraft(ask: ask)) : .permission(PermissionDraft(ask: ask))
    }

    /// The questions being answered; a permission has none.
    var questions: [QuestionDraft] {
        get {
            guard case .questions(let draft) = self else { return [] }
            return draft.questions
        }
        set {
            guard case .questions(var draft) = self else { return }
            draft.questions = newValue
            self = .questions(draft)
        }
    }

    /// The note on a permission verdict; questions take none.
    var note: String {
        get {
            guard case .permission(let draft) = self else { return "" }
            return draft.note
        }
        set {
            guard case .permission(var draft) = self else { return }
            draft.note = newValue
            self = .permission(draft)
        }
    }
}
