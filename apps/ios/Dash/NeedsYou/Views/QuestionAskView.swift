import SwiftUI

/// The questions of an ask, and the button that sends the answers.
struct QuestionAskView: View {
    @Bindable var submission: AskSubmission

    var body: some View {
        ForEach($submission.draft.questions) { $draft in
            QuestionSection(draft: $draft)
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
    Form {
        QuestionAskView(submission: NeedsYouSample.questionSubmission)
    }
}
