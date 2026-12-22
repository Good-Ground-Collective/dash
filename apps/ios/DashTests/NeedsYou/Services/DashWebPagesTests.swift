import Foundation
import Testing

@testable import Dash

struct DashWebPagesTests {
    private static let session =
        "https://dash.doublel.studio/agents?reportedBy=2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099&session="

    @Test(arguments: [
        "needs-input-plain-question",
        "stopped-responding",
    ])
    func linksAnAgentItemToItsSession(name: String) throws {
        let item = try NeedsYouFixtures.item(named: name)
        let sent = try #require(NeedsYouFixtures.jsonObject(named: name)["sessionId"] as? String)

        #expect(DashWebPages.url(for: item).absoluteString == Self.session + sent)
    }

    @Test(arguments: [
        ("major-break", "workflow", "runUrl"),
        ("mention", "mention", "url"),
    ])
    func linksOutToWhereTheItemHappened(name: String, object: String, field: String) throws {
        let item = try NeedsYouFixtures.item(named: name)
        let body = try #require(NeedsYouFixtures.jsonObject(named: name)[object] as? [String: Any])

        #expect(DashWebPages.url(for: item).absoluteString == body[field] as? String)
    }

    @Test func linksAnArtifactCardToTheArtifact() throws {
        let name = "artifact-to-look-at"
        let item = try NeedsYouFixtures.item(named: name)
        let artifactId = try #require(NeedsYouFixtures.jsonObject(named: name)["artifactId"] as? String)

        #expect(DashWebPages.url(for: item).absoluteString == "https://dash.doublel.studio/artifacts/\(artifactId)")
    }

    @Test func linksAnItemWithOneAskToTheQuestion() throws {
        let item = try NeedsYouFixtures.item(named: "needs-input-plain-question")
        let id = try #require(item.openAsks.first).questionId.uuidString.lowercased()

        #expect(DashWebPages.screen(for: item).absoluteString == "https://dash.doublel.studio/questions/\(id)")
    }

    @Test func linksHomeToTheNeedsYouPanel() {
        #expect(DashWebPages.home.absoluteString == "https://dash.doublel.studio/?needsYou=open")
    }
}
