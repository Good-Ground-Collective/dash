import SwiftUI

/// A row that opens its objective, with the way to it in Dash on its context menu.
struct ObjectiveLinkRow: View {
    let model: ObjectiveRowModel

    @State private var showsDashPage = false

    var body: some View {
        NavigationLink(value: ObjectiveRoute(objectiveId: model.id)) {
            ObjectiveRow(model: model)
        }
        .contextMenu {
            Button("Open in Dash", systemImage: "safari") {
                showsDashPage = true
            }
        }
        .dashPageSheet(isPresented: $showsDashPage, url: DashWebPages.objective(id: model.id))
    }
}

#Preview {
    NavigationStack {
        List {
            ForEach(ObjectivesSample.listing.entries) { entry in
                ObjectiveLinkRow(model: entry.row)
            }
        }
    }
}
