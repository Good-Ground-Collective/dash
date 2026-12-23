import SwiftUI

/// An initiative's epics, each opening its own screen on a stack that has `objectiveDestination(client:)`.
struct ObjectiveEpicsSection: View {
    let epics: [EpicObjective]

    var body: some View {
        Section("Epics") {
            ForEach(epics, id: \.summary.id) { epic in
                NavigationLink(value: ObjectiveRoute(objectiveId: epic.summary.id)) {
                    ObjectiveEpicRow(epic: epic)
                }
            }
        }
    }
}

private struct ObjectiveEpicRow: View {
    let epic: EpicObjective

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(epic.summary.title)
            if let progress = ObjectiveProgressSummary(progress: epic.summary.progress, epics: []) {
                Text(progress.label)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

#Preview {
    NavigationStack {
        List {
            ObjectiveEpicsSection(epics: ObjectiveDetailSample.initiative.epics)
        }
        .objectiveDestination(client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}))
    }
}
