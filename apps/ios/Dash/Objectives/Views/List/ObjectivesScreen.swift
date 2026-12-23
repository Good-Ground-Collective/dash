import SwiftUI

/// The Objectives tab. It reads the list each time it appears and each time the app comes to the foreground
/// while it is showing.
struct ObjectivesScreen: View {
    let store: ObjectivesStore

    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ObjectivesList(objectives: store.objectives, hasFailed: store.hasFailed, retry: store.refresh)
            .refreshable {
                await store.refresh()
            }
            .task(id: scenePhase) {
                if scenePhase == .active {
                    await store.refresh()
                }
            }
            .navigationTitle("Objectives")
            .navigationDestination(for: ObjectiveRoute.self) { route in
                ObjectiveDetailPlaceholder(route: route)
            }
            .openInDash(DashWebPages.objectives)
    }
}

#Preview {
    NavigationStack {
        ObjectivesScreen(store: ObjectivesSample.store)
    }
}
