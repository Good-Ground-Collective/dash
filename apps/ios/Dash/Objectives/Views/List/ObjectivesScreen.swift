import SwiftUI

/// The Objectives tab. It reads the list each time it appears and each time the app comes to the foreground
/// while it is showing.
struct ObjectivesScreen: View {
    let store: ObjectivesStore
    let client: DashClient

    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ObjectivesList(listing: store.listing, hasFailed: store.hasFailed, retry: store.refresh)
            .refreshable {
                await store.refresh()
            }
            .task(id: scenePhase) {
                if scenePhase == .active {
                    await store.refresh()
                }
            }
            .navigationTitle("Objectives")
            .objectiveDestination(client: client)
            .openInDash(DashWebPages.objectives)
    }
}

#Preview {
    NavigationStack {
        ObjectivesScreen(
            store: ObjectivesSample.store,
            client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
        )
    }
}
