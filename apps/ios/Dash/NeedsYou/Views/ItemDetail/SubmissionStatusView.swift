import SwiftUI

/// What became of an answer or a dismissal, shown under its buttons.
struct SubmissionStatusView: View {
    let state: SubmissionState

    var body: some View {
        switch state {
        case .ready:
            EmptyView()
        case .sending:
            ProgressView("Sending")
        case .failed(let message):
            Label(message, systemImage: "exclamationmark.triangle")
                .foregroundStyle(.red)
        case .closed(let message):
            Label(message, systemImage: "lock")
        case .sent:
            Label("Sent", systemImage: "checkmark")
        }
    }
}

#Preview {
    Form {
        SubmissionStatusView(state: .closed("Already answered"))
    }
}
