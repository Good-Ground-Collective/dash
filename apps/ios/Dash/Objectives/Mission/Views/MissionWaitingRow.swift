import SwiftUI

struct MissionWaitingRow: View {
    let ticket: MissionWaiting

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(ticket.reference) \(ticket.title)")
            if !ticket.reasons.isEmpty {
                Text(ticket.reasons.joined(separator: "\n"))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

#Preview {
    List {
        ForEach(ObjectiveDetailSample.missionViewModel.waiting) { MissionWaitingRow(ticket: $0) }
    }
}
