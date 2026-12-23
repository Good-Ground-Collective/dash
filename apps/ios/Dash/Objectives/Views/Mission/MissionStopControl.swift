import SwiftUI

/// Asks the mission to stop, once the person confirms, and says where that request stands.
struct MissionStopControl: View {
    let request: MissionStopRequest
    /// The moment the request is judged at, so a stop that expires on screen is offered again.
    let now: Date
    let submission: MissionStopSubmission

    @State private var isConfirming = false

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            if request.canAsk(at: now) {
                Button("Stop mission") {
                    isConfirming = true
                }
                .buttonStyle(.bordered)
                .disabled(submission.state == .sending)
            }
            if let status = request.state(at: now).statusLine {
                Text(status)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            MissionStopProgress(state: submission.state)
        }
        .sheet(isPresented: $isConfirming) {
            MissionStopConfirmation {
                Task {
                    await submission.submit()
                }
            }
        }
    }
}

/// The ask on its way, or why it was not taken.
private struct MissionStopProgress: View {
    let state: MissionStopSubmission.State

    var body: some View {
        switch state {
        case .ready:
            EmptyView()
        case .sending:
            ProgressView("Sending")
        case .failed(let message):
            Label(message, systemImage: "exclamationmark.triangle")
                .font(.footnote)
                .foregroundStyle(.red)
        }
    }
}

#Preview("Not asked") {
    MissionStopControl(
        request: MissionStopRequest(stop: nil, isMissionComplete: false),
        now: .now,
        submission: MissionStopSubmission {}
    )
}

#Preview("Requested") {
    MissionStopControl(
        request: MissionStopRequest(
            stop: MissionStop(requestedAt: .now, delivery: .pending),
            isMissionComplete: false
        ),
        now: .now,
        submission: MissionStopSubmission {}
    )
}
