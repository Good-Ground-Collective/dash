import Foundation

/// How the options of an ask and the variants of its artifacts point at each other. The web app follows
/// the same rules, so both send the same answer for the same tap.
nonisolated struct VariantChoices {
    let ask: NeedsYouAsk

    /// The variants a phone can show live, in the order the card lists them.
    var viewable: [ArtifactVariantRef] {
        (ask.artifacts ?? [])
            .filter { !$0.isWideOnly }
            .flatMap { artifact in
                artifact.variants.map { ArtifactVariantRef(artifactId: artifact.artifactId, key: $0.key) }
            }
    }

    /// The first option, walking the questions in order, that names the variant.
    func choice(for variant: ArtifactVariantRef) -> ArtifactVariantChoice? {
        for (block, question) in ask.questions.enumerated() {
            if let option = question.options.first(where: { $0.variantRef == variant }) {
                return ArtifactVariantChoice(
                    block: block,
                    label: option.label,
                    isRecommended: option.label == question.recommended
                )
            }
        }
        return nil
    }

    /// The variant to show first: that of a picked option, else the first of the linked artifact, else the
    /// first of all. Only variants a phone can show count; `nil` when there is none.
    func requested(drafts: [QuestionDraft], linkedArtifactId: UUID? = nil) -> ArtifactVariantRef? {
        let viewable = viewable
        let picked = drafts.flatMap { draft in
            draft.question.options.filter { draft.selected.contains($0.label) }.compactMap(\.variantRef)
        }
        return picked.first(where: viewable.contains)
            ?? viewable.first { $0.artifactId == linkedArtifactId }
            ?? viewable.first
    }
}

nonisolated extension NeedsYouOption {
    fileprivate var variantRef: ArtifactVariantRef? {
        variant.map { ArtifactVariantRef(artifactId: $0.artifactId, key: $0.key) }
    }
}
