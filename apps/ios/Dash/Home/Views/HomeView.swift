import SwiftUI

/// The first screen of a signed-in phone: the Needs you inbox.
struct HomeView: View {
    static let title = "Dash"

    let inbox: InboxModel

    var body: some View {
        InboxView(model: inbox)
            .navigationTitle(Self.title)
    }
}

#Preview {
    NavigationStack {
        HomeView(inbox: NeedsYouSample.inbox)
    }
}
