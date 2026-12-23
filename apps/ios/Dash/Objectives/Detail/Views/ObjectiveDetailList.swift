import SwiftUI

struct ObjectiveDetailList: View {
    let detail: ObjectiveDetail
    /// Whether the newest read of the objective failed, leaving an older one on screen.
    let isStale: Bool
    let client: DashClient

    var body: some View {
        List {
            if isStale {
                Label("Couldn't load this objective", systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
            }
            ObjectiveHeaderSection(detail: detail)
            if let description = detail.description {
                Section {
                    ObjectiveDescriptionView(text: description)
                }
            }
            if let mission = detail.mission {
                MissionSection(mission: mission) {}
            } else {
                Section("Mission") {
                    Text("No mission reporting")
                        .foregroundStyle(.secondary)
                }
            }
            if !detail.epics.isEmpty {
                ObjectiveEpicsSection(epics: detail.epics, client: client)
            }
        }
    }
}

#Preview("Initiative") {
    NavigationStack {
        ObjectiveDetailList(
            detail: ObjectiveDetailSample.initiative,
            isStale: false,
            client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
        )
    }
}

#Preview("Epic with a mission") {
    NavigationStack {
        ObjectiveDetailList(
            detail: ObjectiveDetailSample.epic,
            isStale: false,
            client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
        )
    }
}
