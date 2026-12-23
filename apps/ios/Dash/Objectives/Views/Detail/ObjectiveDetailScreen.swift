import SwiftUI

/// One initiative or epic and its mission. It is read on opening, on pull, on retry and on coming back to the
/// foreground.
struct ObjectiveDetailScreen: View {
    private let route: ObjectiveRoute

    @State private var store: ObjectiveDetailStore
    @State private var stopSubmission: MissionStopSubmission
    @Environment(\.scenePhase) private var scenePhase

    init(objectiveId: String, client: DashClient) {
        let route = ObjectiveRoute(objectiveId: objectiveId)
        self.route = route

        let store = ObjectiveDetailStore(route: route, client: client)
        _store = State(initialValue: store)
        _stopSubmission = State(initialValue: MissionStopSubmission(send: store.requestMissionStop))
    }

    var body: some View {
        ObjectiveDetailStateView(
            state: store.state,
            route: route,
            stopSubmission: stopSubmission,
            retry: store.retry
        )
        .refreshable {
            await store.load()
        }
        .task(id: LoadTrigger(scenePhase: scenePhase, retries: store.retries)) {
            if scenePhase == .active {
                await store.load()
            }
        }
        .navigationTitle("Objective")
        .navigationBarTitleDisplayMode(.inline)
        .openInDash(DashWebPages.objective(id: route.objectiveId))
    }
}

/// A change in either starts the screen's load again.
nonisolated private struct LoadTrigger: Equatable {
    let scenePhase: ScenePhase
    let retries: Int
}

#Preview {
    NavigationStack {
        ObjectiveDetailScreen(
            objectiveId: "PVT_launch",
            client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
        )
        .objectiveDestination(client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}))
    }
}
