import Foundation
import Testing

@testable import Dash

struct ObjectivesStoreTests {
    private let listing: Data

    init() throws {
        listing = try GoldenFixtures.data(named: "objectives-list")
    }

    @Test func asksForActiveObjectivesWithTheDeviceToken() async throws {
        let listing = listing
        let server = StubServer { _ in StubResponse(body: listing) }
        let store = ObjectivesStore.stubbed(by: server)

        await store.refresh()

        let sent = try #require(server.requests.first)
        #expect(sent.path == "/mc/objectives")
        #expect(sent.url.query() == "status=active")
        #expect(sent.header("Authorization") == "Bearer fake-token")
        #expect(store.listing?.entries.count == 4)
    }

    @Test func keepsTheLastListWhenALoadFails() async {
        let listing = listing
        let calls = Counter()
        let store = ObjectivesStore.stubbed(
            by: StubServer { _ in
                calls.increment() == 1 ? StubResponse(body: listing) : StubResponse(status: 500)
            }
        )

        await store.refresh()
        await store.refresh()

        #expect(store.listing?.entries.count == 4)
        #expect(store.hasFailed)
    }

    @Test func judgesStalenessAgainWhenALoadFails() async throws {
        let listing = listing
        let calls = Counter()
        let server = StubServer { _ in
            calls.increment() == 1 ? StubResponse(body: listing) : StubResponse(status: 500)
        }
        let lastSyncedAt = try #require(MissionControlTimestamp.date(from: "2026-11-26T12:00:00Z"))
        var now = lastSyncedAt + 60
        let store = ObjectivesStore.stubbed(by: server, now: { now })

        await store.refresh()
        #expect(store.listing?.connections.map(\.staleSince) == [nil])

        now = lastSyncedAt + 2 * 60 * 60
        await store.refresh()

        #expect(store.listing?.connections.map(\.staleSince) == [lastSyncedAt])
    }

    @Test func ignoresAnOlderReadThatFailsAfterANewerOne() async {
        let listing = listing
        let gate = StubGate()
        let calls = Counter()
        let store = ObjectivesStore.stubbed(
            by: StubServer { _ in
                calls.increment() == 1 ? StubResponse(status: 500, gate: gate) : StubResponse(body: listing)
            }
        )

        let older = Task { await store.refresh() }
        await gate.waitUntilHeld()
        await store.refresh()
        gate.open()
        await older.value

        #expect(!store.hasFailed)
        #expect(store.listing != nil)
    }

    @Test func saysNothingWhenARefreshIsCancelled() async {
        let gate = StubGate()
        let store = ObjectivesStore.stubbed(by: StubServer { _ in StubResponse(gate: gate) })

        let cancelled = Task { await store.refresh() }
        await gate.waitUntilHeld()
        cancelled.cancel()
        await cancelled.value

        #expect(!store.hasFailed)
    }
}
