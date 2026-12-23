import SwiftUI

struct ObjectiveDetailList: View {
    let detail: ObjectiveDetail
    /// Whether the newest read of the objective failed, leaving an older one on screen.
    let isStale: Bool
    let stopSubmission: MissionStopSubmission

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
                MissionSection(mission: mission) { now in
                    MissionStopControl(request: mission.stopRequest, now: now, submission: stopSubmission)
                }
            } else {
                Section("Mission") {
                    Text("No mission reporting")
                        .foregroundStyle(.secondary)
                }
            }
            if !detail.epics.isEmpty {
                ObjectiveEpicsSection(epics: detail.epics)
            }
        }
    }
}

#Preview("Initiative") {
    NavigationStack {
        ObjectiveDetailList(
            detail: ObjectiveDetailSample.initiative,
            isStale: false,
            stopSubmission: MissionStopSubmission {}
        )
        .objectiveDestination(client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}))
    }
}

#Preview("Epic with a mission") {
    NavigationStack {
        ObjectiveDetailList(
            detail: ObjectiveDetailSample.epic,
            isStale: false,
            stopSubmission: MissionStopSubmission {}
        )
    }
}
