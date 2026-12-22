import SwiftUI

/// What the agent wants to run, with Allow once and Deny.
struct PermissionAskView: View {
    @Binding var draft: PermissionDraft
    let submission: AskSubmission

    var body: some View {
        Section("Permission") {
            LabeledContent("Tool", value: draft.permission.tool)
            VStack(alignment: .leading) {
                Text("Command")
                Text(draft.permission.command)
                    .font(.callout.monospaced())
                    .textSelection(.enabled)
            }
            VStack(alignment: .leading) {
                Text("Working directory")
                Text(draft.permission.cwd)
                    .font(.callout.monospaced())
                    .textSelection(.enabled)
            }
            if let reason = draft.permission.reason {
                Text(reason)
                    .foregroundStyle(.secondary)
            }
        }

        Section {
            Button("Allow once") {
                Task {
                    await submission.allow()
                }
            }
            TextField("Note with Deny (optional)", text: $draft.note, axis: .vertical)
            Button("Deny", role: .destructive) {
                Task {
                    await submission.deny()
                }
            }
            SubmissionStatusView(state: submission.state)
        }
        .disabled(!submission.state.acceptsInput)
    }
}

#Preview {
    @Previewable @State var draft = NeedsYouSample.permissionDraft

    Form {
        PermissionAskView(draft: $draft, submission: NeedsYouSample.permissionSubmission)
    }
}
