import SwiftUI

/// The questions of an ask, and the button that sends the answers.
struct QuestionAskView: View {
    @Binding var draft: QuestionsDraft
    let submission: AskSubmission

    var body: some View {
        ForEach($draft.questions) { $question in
            QuestionSection(draft: $question)
                .disabled(!submission.state.acceptsInput)
        }

        Section {
            Button("Send answer") {
                Task {
                    await submission.submitAnswers()
                }
            }
            .disabled(!submission.state.acceptsInput)
            SubmissionStatusView(state: submission.state)
        }
    }
}

#Preview {
    @Previewable @State var draft = QuestionsDraft(ask: NeedsYouSample.questionSubmission.ask)

    Form {
        QuestionAskView(draft: $draft, submission: NeedsYouSample.questionSubmission)
    }
}
