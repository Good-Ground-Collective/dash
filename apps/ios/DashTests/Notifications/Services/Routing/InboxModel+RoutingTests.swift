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
        let expected = try #require(try JSONDecoder.needsYou.decode(NeedsYouListing.self, from: listing).items.first)

        let path = await inbox.refreshedPath(to: expected.itemId)

        #expect(path == [expected])
        #expect(server.requests.count == 1)
    }
}
