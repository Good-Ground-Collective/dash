import SwiftUI

/// The viewer over a question: one variant live, the others a tap away, and "Choose this" when an option
/// stands for the one shown.
struct VariantSwitcher: View {
    let submission: AskSubmission

    @State private var shown: ArtifactVariantRef
    @Environment(\.dismiss) private var close

    init(submission: AskSubmission, start: ArtifactVariantRef) {
        self.submission = submission
        _shown = State(initialValue: start)
    }

    var body: some View {
        let artifact = submission.ask.artifacts?.first { $0.artifactId == shown.artifactId }

        NavigationStack {
            ScrollView {
                if let artifact {
                    ArtifactView(
                        versionId: artifact.versionId,
                        variantKey: shown.key,
                        questionId: submission.ask.questionId
                    )
                }
            }
            .safeAreaInset(edge: .bottom) {
                VariantControls(submission: submission, shown: $shown)
            }
            .navigationTitle(artifact?.title ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                Button("Done") {
                    close()
                }
            }
        }
    }
}

/// The variants to switch between, and the answer the shown one stands for.
private struct VariantControls: View {
    let submission: AskSubmission
    @Binding var shown: ArtifactVariantRef

    var body: some View {
        let choices = VariantChoices(ask: submission.ask)

        VStack(spacing: 12) {
            if choices.viewable.count > 1 {
                ScrollView(.horizontal) {
                    HStack {
                        ForEach(choices.viewable) { variant in
                            VariantButton(
                                label: label(of: variant),
                                isShown: variant == shown
                            ) {
                                shown = variant
                            }
                        }
                    }
                }
            }
            if let choice = choices.choice(for: shown) {
                ChooseVariantButton(
                    variantKey: shown.key,
                    variantLabel: label(of: shown),
                    isRecommended: choice.isRecommended,
                    isChosen: choice.isPicked(in: submission.questionDrafts)
                ) {
                    submission.choose(choice)
                }
                .disabled(!submission.state.acceptsInput)
            }
        }
        .padding()
        .frame(maxWidth: .infinity)
        .background(.bar)
    }

    private func label(of ref: ArtifactVariantRef) -> String {
        let artifact = submission.ask.artifacts?.first { $0.artifactId == ref.artifactId }
        return artifact?.variants.first { $0.key == ref.key }?.label ?? ref.key
    }
}

private struct VariantButton: View {
    let label: String
    let isShown: Bool
    let show: () -> Void

    var body: some View {
        Button(action: show) {
            Text(label)
                .fontWeight(isShown ? .bold : .regular)
        }
        .buttonStyle(.bordered)
        .accessibilityAddTraits(isShown ? .isSelected : [])
    }
}

private struct ChooseVariantButton: View {
    let variantKey: String
    let variantLabel: String
    let isRecommended: Bool
    let isChosen: Bool
    let choose: () -> Void

    var body: some View {
        VStack(spacing: 4) {
            if isRecommended {
                Text("Recommended")
                    .font(.caption.bold())
                    .foregroundStyle(.secondary)
            }
            Button(action: choose) {
                Label("Choose this", systemImage: isChosen ? "checkmark.circle.fill" : "circle")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .accessibilityLabel("Choose \(variantKey): \(variantLabel)")
            .accessibilityAddTraits(isChosen ? .isSelected : [])
        }
    }
}

#Preview {
    @Previewable @State var submission = NeedsYouSample.artifactSubmission

    if let start = VariantChoices(ask: submission.ask).viewable.first {
        VariantSwitcher(submission: submission, start: start)
    }
}
