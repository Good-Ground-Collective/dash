import SwiftUI

/// One objective's screen, which shows only its id and the way to it in Dash.
struct ObjectiveDetailPlaceholder: View {
    let route: ObjectiveRoute

    var body: some View {
        List {
            Text(route.objectiveId)
                .textSelection(.enabled)
        }
        .navigationTitle("Objective")
        .openInDash(DashWebPages.objective(id: route.objectiveId))
    }
}

#Preview {
    NavigationStack {
        ObjectiveDetailPlaceholder(route: ObjectiveRoute(objectiveId: "PVT_launch"))
    }
}
