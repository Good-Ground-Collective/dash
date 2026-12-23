import SwiftUI
import UIKit

/// The artifacts an ask is about. A thumbnail opens the viewer on its variant; one built only for a wide
/// screen offers its question's link to open on a desktop instead.
struct AskArtifacts: View {
    let submission: AskSubmission

    @State private var opened: ArtifactVariantRef?
    @State private var offersDesktop = false
    @State private var hasCopiedLink = false

    var body: some View {
        let choices = VariantChoices(ask: submission.ask)

        VStack(alignment: .leading, spacing: 12) {
            ForEach(submission.ask.artifacts ?? [], id: \.artifactId) { artifact in
                ArtifactStrip(
                    artifact: artifact,
                    choices: choices,
                    drafts: submission.questionDrafts,
                    openVariant: { opened = $0 },
                    offerDesktop: { offersDesktop = true }
                )
            }
            if let start = choices.requested(drafts: submission.questionDrafts) {
                Button("Open") {
                    opened = start
                }
                .buttonStyle(.bordered)
            }
            if hasCopiedLink {
                Label(
                    "Link copied. Open it on a desktop screen to see the whole artifact.",
                    systemImage: "checkmark"
                )
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
        }
        .asyncImageURLSession(.artifactThumbnails)
        .sheet(item: $opened) { variant in
            VariantSwitcher(submission: submission, start: variant)
        }
        .alert("Built for a wide screen.", isPresented: $offersDesktop) {
            Button("Open on desktop") {
                UIPasteboard.general.url = DashWebPages.question(submission.ask.questionId)
                hasCopiedLink = true
            }
            Button("Cancel", role: .cancel) {}
        }
    }
}

#Preview {
    @Previewable @State var submission = NeedsYouSample.artifactSubmission

    Form {
        AskArtifacts(submission: submission)
    }
}
