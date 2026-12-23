import Foundation
import Testing

@testable import Dash

struct InboxModelTests {
    private let listing: Data

    init() throws {
        listing = try NeedsYouFixtures.data(named: NeedsYouFixtures.listingName)
    }

    @Test func keepsTheServersNewestFirstOrder() async throws {
        let sent = try #require(
            NeedsYouFixtures.jsonObject(named: NeedsYouFixtures.listingName)["items"] as? [[String: Any]]
        )
        let model = InboxModel.stubbed(by: server())

        await model.refresh()

        let shown = try #require(model.items).compactMap { $0.itemId?.uuidString.lowercased() }
        #expect(shown == sent.compactMap { $0["id"] as? String })
    }

    @Test func countsEverythingButLostAgentsAndArtifactCards() async throws {
        let model = InboxModel.stubbed(by: server())

        await model.refresh()

        let items = try #require(model.items)
        #expect(items.count == 10)
        #expect(model.waitingCount == 8)
    }

    @Test func skipsKindsItDoesNotKnow() async throws {
        var body = try NeedsYouFixtures.jsonObject(named: NeedsYouFixtures.listingName)
        let known = try #require(body["items"] as? [Any])
        body["items"] = [["kind": "orphaned_objective"]] + known
        let data = try JSONSerialization.data(withJSONObject: body)
        let model = InboxModel.stubbed(by: StubServer { _ in StubResponse(body: data) })

        await model.refresh()

        #expect(model.items?.count == known.count)
    }

    @Test func keepsTheLastListWhenALoadFails() async {
        let listing = listing
        let calls = Counter()
        let model = InboxModel.stubbed(
            by: StubServer { _ in
                calls.increment() == 1
                    ? StubResponse(body: listing) : .json(#"{"code":"BROKEN","message":"boom"}"#, status: 500)
            }
        )

        await model.refresh()
        await model.refresh()

        #expect(model.items?.count == 10)
        #expect(model.loadError == "Couldn't load Needs you. Pull to try again.")
    }

    @Test func keepsTheNewerListWhenAnOlderReadArrivesLast() async throws {
        let gate = StubGate()
        let newer = try listingOfOne()
        let model = InboxModel.stubbed(by: server(holdingTheFirst: StubResponse(body: listing, gate: gate), newer))

        let older = Task { await model.refresh() }
        await gate.waitUntilHeld()
        await model.refresh()
        gate.open()
        await older.value

        #expect(model.items?.count == 1)
    }

    @Test func givesAnOlderReadItsOwnListAfterANewerOneReplacedIt() async throws {
        let gate = StubGate()
        let newer = try listingOfOne()
        let model = InboxModel.stubbed(by: server(holdingTheFirst: StubResponse(body: listing, gate: gate), newer))

        let older = Task { await model.refreshedItems() }
        await gate.waitUntilHeld()
        await model.refresh()
        gate.open()
        let fetched = await older.value

        #expect(fetched?.count == 10)
        #expect(model.items?.count == 1)
    }

    @Test func ignoresAnOlderReadThatFailsAfterANewerOne() async throws {
        let gate = StubGate()
        let failure = StubResponse(status: 500, gate: gate)
        let model = InboxModel.stubbed(by: server(holdingTheFirst: failure, StubResponse(body: listing)))

        let older = Task { await model.refresh() }
        await gate.waitUntilHeld()
        await model.refresh()
        gate.open()
        await older.value

        #expect(model.loadError == nil)
        #expect(model.items?.count == 10)
    }

    @Test func saysNothingWhenARefreshIsCancelled() async throws {
        let gate = StubGate()
        let listing = listing
        let held = try listingOfOne()
        let calls = Counter()
        let model = InboxModel.stubbed(
            by: StubServer { _ in
                calls.increment() == 1
                    ? StubResponse(body: listing) : StubResponse(body: held.body, gate: gate)
            }
        )
        await model.refresh()
        let shown = model.items

        let cancelled = Task { await model.refresh() }
        await gate.waitUntilHeld()
        cancelled.cancel()
        await cancelled.value

        #expect(model.loadError == nil)
        #expect(model.items == shown)
    }

    @Test func answersThenReadsTheListAgain() async throws {
        let server = server()
        let model = InboxModel.stubbed(by: server)
        let itemId = try #require(UUID(uuidString: "A0000000-0000-4000-8000-000000000001"))
        let ask = try NeedsYouFixtures.ask(named: "needs-input-permission-ask")

        let verdict = PermissionDraft(questionId: ask.questionId, permission: try #require(ask.permission))

        try await model.answer(itemId: itemId, request: verdict.allowance())

        let sent = try #require(server.requests.first)
        #expect(sent.method == "POST")
        #expect(sent.path == "/mc/api/needs-you/a0000000-0000-4000-8000-000000000001/answer")
        #expect(sent.header("Content-Type") == "application/json")
        #expect(sent.header("Authorization") == "Bearer fake-token")
        #expect(sent.header("Origin") == nil)
        #expect(server.requests.map(\.method) == ["POST", "GET"])
    }

    @Test func dismissesThenReadsTheListAgain() async throws {
        let server = server()
        let model = InboxModel.stubbed(by: server)
        let itemId = try #require(UUID(uuidString: "A0000000-0000-4000-8000-000000000005"))

        try await model.dismiss(itemId: itemId)

        let sent = try #require(server.requests.first)
        #expect(sent.path == "/mc/api/needs-you/a0000000-0000-4000-8000-000000000005/dismiss")
        #expect(sent.header("Content-Type") == "application/json")
        #expect(sent.header("Origin") == nil)
        #expect(server.requests.map(\.method) == ["POST", "GET"])
    }

    private func server() -> StubServer {
        let listing = listing
        return StubServer { _ in StubResponse(body: listing) }
    }

    /// A server that answers its first request with `first`, and every later one with `later`.
    private func server(holdingTheFirst first: StubResponse, _ later: StubResponse) -> StubServer {
        let calls = Counter()
        return StubServer { _ in calls.increment() == 1 ? first : later }
    }

    private func listingOfOne() throws -> StubResponse {
        var body = try NeedsYouFixtures.jsonObject(named: NeedsYouFixtures.listingName)
        let items = try #require(body["items"] as? [Any])
        body["items"] = Array(items.prefix(1))
        return StubResponse(body: try JSONSerialization.data(withJSONObject: body))
    }
}
