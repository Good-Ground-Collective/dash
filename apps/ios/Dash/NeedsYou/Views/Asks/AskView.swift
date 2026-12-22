import SwiftUI

/// One open ask: why it is asked, what it is about, and the controls that reply to it.
struct AskView: View {
    @Bindable var submission: AskSubmission
    let showsPageButton: Bool

    var body: some View {
        Section {
            Text(submission.ask.context)
            ForEach(submission.ask.artifacts ?? [], id: \.artifactId) { artifact in
                DashPageButton(title: artifact.title, url: DashWebPages.artifact(artifact.artifactId))
            }
            if showsPageButton {
                DashPageButton(
                    title: String(localized: "Open in Dash"),
                    url: DashWebPages.question(submission.ask.questionId)
                )
            }
        }

        if let permission = submission.ask.permission {
            PermissionAskView(permission: permission, submission: submission)
        } else {
            QuestionAskView(submission: submission)
        }
    }
}

#Preview {
    Form {
        AskView(submission: NeedsYouSample.questionSubmission, showsPageButton: true)
    }
}
