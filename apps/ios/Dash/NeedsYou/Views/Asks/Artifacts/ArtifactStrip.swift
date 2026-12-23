import SwiftUI

/// One artifact's title over a tile for each of its variants.
struct ArtifactStrip: View {
    let artifact: NeedsYouAskArtifact
    let choices: VariantChoices
    let drafts: [QuestionDraft]
    let openVariant: (ArtifactVariantRef) -> Void
    let offerDesktop: () -> Void

    var body: some View {
        VStack(alignment: .leading) {
            Text(artifact.title)
                .font(.subheadline.bold())
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    ForEach(artifact.variants, id: \.key) { variant in
                        let ref = ArtifactVariantRef(artifactId: artifact.artifactId, key: variant.key)
                        let choice = choices.choice(for: ref)

                        ArtifactTile(
                            label: variant.label,
                            thumbnail: artifact.thumbnailURL(of: variant),
                            isRecommended: choice?.isRecommended == true,
                            isChosen: choice?.isPicked(in: drafts) == true
                        ) {
                            open(ref)
                        }
                    }
                }
            }
        }
    }

    private func open(_ variant: ArtifactVariantRef) {
        if artifact.isWideOnly {
            offerDesktop()
        } else {
            openVariant(variant)
        }
    }
}

#Preview {
    let ask = NeedsYouSample.artifactSubmission.ask

    Form {
        ForEach(ask.artifacts ?? [], id: \.artifactId) { artifact in
            ArtifactStrip(
                artifact: artifact,
                choices: VariantChoices(ask: ask),
                drafts: [],
                openVariant: { _ in },
                offerDesktop: {}
            )
        }
    }
}
