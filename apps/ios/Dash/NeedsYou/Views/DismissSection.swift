import SwiftUI

struct DismissSection: View {
    let dismissal: ItemDismissal

    var body: some View {
        Section {
            Button("Dismiss", role: .destructive) {
                Task {
                    await dismissal.dismiss()
                }
            }
            .disabled(!dismissal.state.acceptsInput)
            SubmissionStatusView(state: dismissal.state)
        }
    }
}

#Preview {
    Form {
        DismissSection(dismissal: ItemDismissal {})
    }
}
