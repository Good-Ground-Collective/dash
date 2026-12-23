import SwiftUI

/// One initiative or epic and its mission. It is read on opening, on pull and on coming back to the foreground.
struct ObjectiveDetailScreen: View {
    private let route: ObjectiveRoute
    private let client: DashClient

    @State private var store: ObjectiveDetailStore
    @Environment(\.scenePhase) private var scenePhase

    init(objectiveId: String, client: DashClient) {
        let route = ObjectiveRoute(objectiveId: objectiveId)
        self.route = route
        self.client = client
        _store = State(initialValue: ObjectiveDetailStore(route: route, client: client))
    }

    var body: some View {
        ObjectiveDetailStateView(state: store.state, route: route, client: client, retry: store.retry)
            .refreshable {
                await store.load()
            }
            .task(id: scenePhase) {
                if scenePhase == .active {
                    await store.load()
                }
            }
            .navigationTitle("Objective")
            .navigationBarTitleDisplayMode(.inline)
            .openInDash(DashWebPages.objective(route))
    }
}

#Preview {
    NavigationStack {
        ObjectiveDetailScreen(
            objectiveId: "PVT_launch",
            client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
        )
    }
}
