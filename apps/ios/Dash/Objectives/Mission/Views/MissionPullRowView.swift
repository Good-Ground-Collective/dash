import SwiftUI

/// The verdict on the left and the link to the pull request on the right.
struct MissionPullRowView: View {
    let pull: MissionPullRow

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                TonePill(label: pull.verdict, tone: pull.verdictTone)
                if let pullState = pull.pullState {
                    Text(pullState)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if let url = pull.url {
                    Link(pull.reference, destination: url)
                        .buttonStyle(.borderless)
                } else {
                    Text(pull.reference)
                        .foregroundStyle(.secondary)
                }
            }
            Text("\(pull.ticketReference) \(pull.ticketTitle)")
                .font(.subheadline)
            if !pull.reasons.isEmpty {
                Text(pull.reasons.joined(separator: "\n"))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

#Preview {
    List {
        ForEach(ObjectiveDetailSample.missionViewModel.pulls) { MissionPullRowView(pull: $0) }
    }
}
