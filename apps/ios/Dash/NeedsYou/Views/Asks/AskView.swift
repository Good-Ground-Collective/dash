import SwiftUI

/// One open ask: why it is asked, what it is about, and the controls that reply to it.
struct AskView: View {
    let submission: AskSubmission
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

        switch submission.draft {
        case .questions(let draft):
            QuestionAskView(draft: questionsBinding(startingAt: draft), submission: submission)
        case .permission(let draft):
            if let permission = submission.ask.permission {
                PermissionAskView(
                    permission: permission,
                    draft: permissionBinding(startingAt: draft),
                    submission: submission
                )
            }
        }
    }

    /// Reads the submission's current answers, so that two edits between renders both land.
    private func questionsBinding(startingAt initial: QuestionsDraft) -> Binding<QuestionsDraft> {
        Binding {
            guard case .questions(let current) = submission.draft else { return initial }
            return current
        } set: {
            submission.draft = .questions($0)
        }
    }

    /// Reads the submission's current verdict, so that two edits between renders both land.
    private func permissionBinding(startingAt initial: PermissionDraft) -> Binding<PermissionDraft> {
        Binding {
            guard case .permission(let current) = submission.draft else { return initial }
            return current
        } set: {
            submission.draft = .permission($0)
        }
    }
}

#Preview {
    Form {
        AskView(submission: NeedsYouSample.questionSubmission, showsPageButton: true)
    }
}
