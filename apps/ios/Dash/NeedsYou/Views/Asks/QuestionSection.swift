import SwiftUI

/// One question: its options as radio buttons or checkboxes, and a free-text field.
struct QuestionSection: View {
    @Binding var draft: QuestionDraft

    var body: some View {
        Section(draft.question.header) {
            Text(draft.question.question)
            ForEach(draft.question.options, id: \.label) { option in
                OptionRow(
                    option: option,
                    isMultiSelect: draft.question.multiSelect,
                    isSelected: draft.selected.contains(option.label)
                ) {
                    draft.toggle(option.label)
                }
            }
            TextField("Other", text: $draft.other, axis: .vertical)
        }
    }
}

#Preview {
    @Previewable @State var draft = QuestionsDraft(ask: NeedsYouSample.questionSubmission.ask).questions[0]

    Form {
        QuestionSection(draft: $draft)
    }
}
