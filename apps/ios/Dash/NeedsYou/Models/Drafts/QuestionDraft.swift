import Foundation

/// The reply being written to one question.
nonisolated struct QuestionDraft: Identifiable, Equatable, Sendable {
    /// The question's place in the list the ask sent, which tells apart questions worded alike.
    let id: Int
    let question: NeedsYouQuestion
    private(set) var selected: Set<String> = []
    var other = ""

    init(question: NeedsYouQuestion, position: Int) {
        id = position
        self.question = question
    }

    /// Picks or unpicks an offered option. A single-select question holds one at most.
    mutating func toggle(_ label: String) {
        guard question.options.contains(where: { $0.label == label }) else { return }

        if selected.contains(label) {
            selected.remove(label)
        } else if question.multiSelect {
            selected.insert(label)
        } else {
            selected = [label]
        }
    }

    /// Picks an offered option and never unpicks it. On a single-select question the choice also replaces
    /// any typed answer, as it does on the web.
    mutating func choose(_ label: String) {
        guard question.options.contains(where: { $0.label == label }) else { return }

        if !selected.contains(label) {
            toggle(label)
        }
        if !question.multiSelect {
            other = ""
        }
    }

    /// The entry to send, with labels in the order they were offered.
    func answer() throws(AnswerDraftError) -> NeedsYouAnswer {
        let labels = question.options.map(\.label).filter(selected.contains)
        let text = other.trimmingCharacters(in: .whitespacesAndNewlines)

        guard labels.allSatisfy({ AnswerLimits.label.contains($0.utf16.count) }) else {
            throw .labelLength(header: question.header)
        }
        guard text.utf16.count <= AnswerLimits.freeText else {
            throw .otherTooLong(header: question.header)
        }
        guard !labels.isEmpty || !text.isEmpty else {
            throw .unanswered(header: question.header)
        }
        return NeedsYouAnswer(selected: labels, other: text.isEmpty ? nil : text)
    }
}
