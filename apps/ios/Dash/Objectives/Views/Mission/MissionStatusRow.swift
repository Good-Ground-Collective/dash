import SwiftUI

/// The mission's health on the left, room for a control on the right, and who is running it underneath. The
/// health is judged again every second, so a mission that goes quiet says so while the screen is open. The control
/// is given the same moment.
struct MissionStatusRow<StopControl: View>: View {
    let mission: MissionViewModel
    @ViewBuilder let stopControl: (Date) -> StopControl

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { timeline in
            let health = mission.health(at: timeline.date)

            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    TonePill(label: health.label, tone: health.tone)
                    Spacer()
                    stopControl(timeline.date)
                }
                MissionScopeLine(mission: mission)
                    .font(.subheadline.weight(.medium))
                Text("\(mission.harness) session \(mission.session)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Text("reported \(mission.receivedAt, format: .relative(presentation: .named))")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

/// Names the epic or initiative the mission runs over.
private struct MissionScopeLine: View {
    let mission: MissionViewModel

    var body: some View {
        switch mission.scope {
        case .initiative: Text("Initiative \(mission.scopeTitle)")
        case .epic: Text("Epic \(mission.scopeReference) \(mission.scopeTitle)")
        }
    }
}

#Preview {
    List {
        MissionStatusRow(mission: ObjectiveDetailSample.missionViewModel) { _ in }
    }
}
