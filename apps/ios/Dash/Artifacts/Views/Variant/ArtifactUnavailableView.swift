import SwiftUI

/// Stands in for an artifact that would not load, and offers the question on the web instead.
struct ArtifactUnavailableView: View {
    let questionId: UUID

    var body: some View {
        ContentUnavailableView {
            Label("Couldn't load this artifact", systemImage: "exclamationmark.triangle")
        } actions: {
            DashPageButton(title: "Open in Dash", url: DashWebPages.question(questionId))
        }
    }
}

#Preview {
    ArtifactUnavailableView(questionId: UUID())
}
