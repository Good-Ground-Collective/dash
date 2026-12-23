import Foundation
import Testing

@testable import Dash

struct ArtifactPresentationTests {
    @Test(arguments: [
        ("needs-input-several-artifacts", "Survey board", true),
        ("needs-input-wide-only-artifact", "Release timeline", true),
        ("needs-input-several-artifacts", "Benches layout", false),
        ("needs-input-several-artifacts", "Bench cards", false),
        ("needs-input-several-artifacts", "Rollout notes", false),
        ("needs-input-several-artifacts", "Cart flow", false),
    ])
    func isWideOnlyWhenOnlyAWideScreenWasDesignedFor(fixture: String, title: String, isWideOnly: Bool) throws {
        let artifact = try Self.artifact(titled: title, in: fixture)

        #expect(artifact.isWideOnly == isWideOnly)
    }

    @Test(arguments: [
        ("Benches layout", "https://thumbnails.example.test/t/A-compact.png"),
        ("Survey board", "https://thumbnails.example.test/t/board-wide.png"),
    ])
    func drawsTheCompactRenderUnlessWideOnly(title: String, url: String) throws {
        let artifact = try Self.artifact(titled: title, in: "needs-input-several-artifacts")
        let variant = try #require(artifact.variants.first)

        #expect(artifact.thumbnailURL(of: variant) == URL(string: url))
    }

    @Test func hasNoThumbnailBeforeARenderFinishes() throws {
        let artifact = try Self.artifact(titled: "Benches layout", in: "needs-input-several-artifacts")
        let unrendered = try #require(artifact.variants.last)

        #expect(artifact.thumbnailURL(of: unrendered) == nil)
    }

    private static func artifact(titled title: String, in fixture: String) throws -> NeedsYouAskArtifact {
        let ask = try NeedsYouFixtures.ask(named: fixture)
        return try #require(ask.artifacts?.first { $0.title == title })
    }
}
