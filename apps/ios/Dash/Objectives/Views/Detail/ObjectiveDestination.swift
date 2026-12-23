import SwiftUI

extension View {
    /// Opens the objective's screen for every `ObjectiveRoute` pushed on this stack. Goes on the stack's root.
    func objectiveDestination(client: DashClient) -> some View {
        navigationDestination(for: ObjectiveRoute.self) { route in
            ObjectiveDetailScreen(objectiveId: route.objectiveId, client: client)
        }
    }
}

#Preview {
    NavigationStack {
        NavigationLink("Launch", value: ObjectiveRoute(objectiveId: "PVT_launch"))
            .objectiveDestination(client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}))
    }
}
