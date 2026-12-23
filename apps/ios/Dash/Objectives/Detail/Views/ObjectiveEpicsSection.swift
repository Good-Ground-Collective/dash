import SwiftUI

/// An initiative's epics, each opening its own screen on whichever stack this one sits on.
struct ObjectiveEpicsSection: View {
    let epics: [EpicObjective]
    let client: DashClient

    var body: some View {
        Section("Epics") {
            ForEach(epics, id: \.summary.id) { epic in
                NavigationLink {
                    ObjectiveDetailScreen(objectiveId: epic.summary.id, client: client)
                } label: {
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
            ObjectiveEpicsSection(
                epics: ObjectiveDetailSample.initiative.epics,
                client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
            )
        }
    }
}
