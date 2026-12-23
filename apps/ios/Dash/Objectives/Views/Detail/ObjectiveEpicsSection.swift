import SwiftUI

/// An initiative's epics, each opening its own screen on a stack that has `objectiveDestination(client:)`.
struct ObjectiveEpicsSection: View {
    let epics: [ObjectiveEpicRowModel]

    var body: some View {
        Section("Epics") {
            ForEach(epics) { epic in
                NavigationLink(value: ObjectiveRoute(objectiveId: epic.id)) {
                    ObjectiveEpicRow(epic: epic)
                }
            }
        }
    }
}

private struct ObjectiveEpicRow: View {
    let epic: ObjectiveEpicRowModel

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(epic.title)
            if let progress = epic.progress {
                Text(progress.text)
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
