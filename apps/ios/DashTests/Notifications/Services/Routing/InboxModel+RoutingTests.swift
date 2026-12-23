import Foundation
import Testing

@testable import Dash

struct InboxModelRoutingTests {
    @Test func opensAListedItemAndFallsBackToHome() async throws {
        let listing = try NeedsYouFixtures.data(named: NeedsYouFixtures.listingName)
        let server = StubServer { _ in StubResponse(body: listing) }
        let inbox = InboxModel.stubbed(by: server)
        await inbox.refresh()
        let item = try #require(inbox.items?.first)

        #expect(inbox.path(to: item.itemId) == [item])
        #expect(inbox.path(to: UUID()).isEmpty)
        #expect(inbox.path(to: nil).isEmpty)
    }

    @Test func readsTheListBeforeOpeningATappedItem() async throws {
        let listing = try NeedsYouFixtures.data(named: NeedsYouFixtures.listingName)
        let server = StubServer { _ in StubResponse(body: listing) }
        let inbox = InboxModel.stubbed(by: server)
        let expected = try #require(
            try JSONDecoder.missionControl.decode(NeedsYouListing.self, from: listing).items.first
        )

        let path = await inbox.refreshedPath(to: expected.itemId)

        #expect(path == [expected])
        #expect(server.requests.count == 1)
    }

    @Test func opensATappedItemOnItsArtifactsCurrentVersion() async throws {
        let name = "needs-input-multi-select-artifacts"
        let older = String(decoding: try NeedsYouFixtures.data(named: name), as: UTF8.self)
        let current = older.replacingOccurrences(
            of: "e0000000-0000-4000-8000-000000000003",
            with: "e0000000-0000-4000-8000-000000000004"
        )
        let reads = Counter()
        let server = StubServer { _ in
            .json("{\"items\":[\(reads.increment() == 1 ? older : current)]}")
        }
        let inbox = InboxModel.stubbed(by: server)
        await inbox.refresh()
        let listed = try #require(inbox.items?.first)

        let path = await inbox.refreshedPath(to: listed.itemId)

        let versionId = path?.first?.openAsks.first?.artifacts?.first?.versionId
        #expect(versionId == UUID(uuidString: "e0000000-0000-4000-8000-000000000004"))
    }
}
