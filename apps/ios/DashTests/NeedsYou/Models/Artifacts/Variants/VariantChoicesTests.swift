import Foundation
import Testing

@testable import Dash

struct VariantChoicesTests {
    private static let fixture = "needs-input-multi-select-artifacts"
    private static let severalArtifacts = "needs-input-several-artifacts"

    private let ask: NeedsYouAsk
    private let artifactId: UUID

    init() throws {
        ask = try NeedsYouFixtures.ask(named: Self.fixture)
        artifactId = try #require(ask.artifacts?.first?.artifactId)
    }

    @Test func matchesAVariantToItsOptionAndSeesItRecommended() {
        let choices = VariantChoices(ask: ask)

        #expect(
            choices.choice(for: variant("A"))
                == ArtifactVariantChoice(block: 0, label: "Dense table", isRecommended: true)
        )
        #expect(
            choices.choice(for: variant("B"))
                == ArtifactVariantChoice(block: 0, label: "Grouped by bench", isRecommended: false)
        )
    }

    @Test func matchesNoOptionForAVariantNoneNames() {
        let choices = VariantChoices(ask: ask)

        #expect(choices.choice(for: variant("C")) == nil)
        #expect(choices.choice(for: ArtifactVariantRef(artifactId: UUID(), key: "A")) == nil)
    }

    @Test func takesTheFirstQuestionThatNamesTheVariant() throws {
        let choices = VariantChoices(ask: try NeedsYouFixtures.ask(named: Self.severalArtifacts))

        #expect(choices.choice(for: variant("A"))?.label == "Dense table")
        #expect(
            choices.choice(for: try variant("A", of: "Bench cards"))
                == ArtifactVariantChoice(block: 1, label: "Stacked cards", isRecommended: true)
        )
        #expect(choices.choice(for: try variant("B", of: "Bench cards")) == nil)
    }

    @Test func startsOnThePickedOptionsVariant() {
        var draft = QuestionsDraft(ask: ask)
        draft.questions[0].toggle("Grouped by bench")

        #expect(VariantChoices(ask: ask).requested(drafts: draft.questions) == variant("B"))
    }

    @Test func startsOnTheFirstVariantWhenNothingPickedNamesOne() {
        var draft = QuestionsDraft(ask: ask)
        draft.questions[0].toggle("Neither")

        #expect(VariantChoices(ask: ask).requested(drafts: draft.questions) == variant("A"))
    }

    @Test func startsOnTheLinkedArtifactUnlessItCannotBeShown() throws {
        let choices = VariantChoices(ask: try NeedsYouFixtures.ask(named: Self.severalArtifacts))
        let linked = try variant("A", of: "Bench cards")

        #expect(choices.requested(drafts: [], linkedArtifactId: linked.artifactId) == linked)
        #expect(choices.requested(drafts: [], linkedArtifactId: UUID()) == variant("A"))
    }

    @Test func passesOverAWideOnlyArtifactEvenWhenPickedOrLinked() throws {
        let ask = try NeedsYouFixtures.ask(named: Self.severalArtifacts)
        let wide = try variant("A", of: "Survey board")
        var draft = QuestionsDraft(ask: ask)
        draft.questions[0].toggle("Wide board")

        let start = VariantChoices(ask: ask).requested(drafts: draft.questions, linkedArtifactId: wide.artifactId)

        #expect(start == variant("A"))
    }

    @Test func hasNoStartWhenEveryArtifactIsWideOnly() throws {
        let wide = try NeedsYouFixtures.ask(named: "needs-input-wide-only-artifact")

        #expect(VariantChoices(ask: wide).requested(drafts: []) == nil)
    }

    private func variant(_ key: String) -> ArtifactVariantRef {
        ArtifactVariantRef(artifactId: artifactId, key: key)
    }

    private func variant(_ key: String, of title: String) throws -> ArtifactVariantRef {
        let several = try NeedsYouFixtures.ask(named: Self.severalArtifacts)
        let artifact = try #require(several.artifacts?.first { $0.title == title })
        return ArtifactVariantRef(artifactId: artifact.artifactId, key: key)
    }
}
