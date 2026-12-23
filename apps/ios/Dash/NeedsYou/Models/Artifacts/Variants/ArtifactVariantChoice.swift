/// The option of a question that picking a variant stands for.
nonisolated struct ArtifactVariantChoice: Equatable, Sendable {
    /// The question's place in the list the ask sent.
    let block: Int
    let label: String
    let isRecommended: Bool

    func isPicked(in drafts: [QuestionDraft]) -> Bool {
        drafts.indices.contains(block) && drafts[block].selected.contains(label)
    }
}
