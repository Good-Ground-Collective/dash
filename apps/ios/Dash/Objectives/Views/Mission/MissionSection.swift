import SwiftUI

/// The sections of a list that show a mission.
struct MissionSection<StopControl: View>: View {
    let mission: MissionViewModel
    /// What sits opposite the mission's state, given the moment the state is judged at.
    @ViewBuilder let stopControl: (Date) -> StopControl

    var body: some View {
        Section("Mission") {
            MissionStatusRow(mission: mission, stopControl: stopControl)
            MissionBucketGrid(buckets: mission.buckets)
        }
        if !mission.waiting.isEmpty {
            Section("Waiting on you") {
                ForEach(mission.waiting) { MissionWaitingRow(ticket: $0) }
            }
        }
        if !mission.next.isEmpty {
            Section("Next, on its own") {
                ForEach(mission.next) { MissionNextRows(action: $0) }
            }
        }
        if !mission.unlisted.isEmpty {
            Section("Unlisted") {
                ForEach(mission.unlisted) { MissionUnlistedRow(item: $0) }
            }
        }
        if !mission.pulls.isEmpty {
            Section("Pull requests and the merge policy") {
                ForEach(mission.pulls) { MissionPullRowView(pull: $0) }
            }
        }
    }
}

#Preview {
    List {
        MissionSection(mission: ObjectiveDetailSample.missionViewModel) { _ in }
    }
}
