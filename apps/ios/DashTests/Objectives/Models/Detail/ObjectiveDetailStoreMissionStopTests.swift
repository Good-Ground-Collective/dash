import Foundation
import Synchronization
import Testing

@testable import Dash

struct ObjectiveDetailStoreMissionStopTests {
    private nonisolated static let accepted = StubResponse.json(
        #"{"stop":{"id":"5f0c7a52-1d3e-4b8a-9c61-0a2b3c4d5e6f","requestedAt":"2026-11-26T12:00:00.000Z"}}"#,
        status: 202
    )
    private nonisolated static let requestedAt = Date(timeIntervalSince1970: 1_795_694_400)

    @Test func postsWithTheDeviceTokenAndNoBodyThenReadsTheMissionAgain() async throws {
        let server = try server { _, mission in mission }
        let store = store(for: "E1", server: server)
        await store.load()
        let earlierRequests = server.requests.count

        try await store.requestMissionStop()

        let sent = Array(server.requests.dropFirst(earlierRequests))
        #expect(sent.map(\.method) == ["POST", "GET"])
        #expect(
            sent.map(\.url.absoluteString) == [
                "https://dash.doublel.studio/mc/objectives/E1/mission/stop",
                "https://dash.doublel.studio/mc/objectives/E1/mission",
            ]
        )
        #expect(sent.first?.header("Authorization") == "Bearer fake-token")
        #expect(sent.first?.body.isEmpty == true)
    }

    @Test func showsTheRequestEvenWhenTheMissionCannotBeReadAgain() async throws {
        let isDown = Mutex(false)
        let server = try server { _, mission in
            isDown.withLock { $0 } ? .json("{}", status: 500) : mission
        }
        let store = store(for: "E1", server: server)
        await store.load()

        isDown.withLock { $0 = true }
        try await store.requestMissionStop()

        let request = try #require(shownStopRequest(store))
        #expect(request.stop == MissionStop(requestedAt: Self.requestedAt, delivery: .pending))
    }

    @Test func showsWhatTheNewerReadOfTheMissionSays() async throws {
        let delivered = try GoldenFixtures.data(named: "mission-stop-delivered")
        let reads = Counter()
        let server = try server { _, mission in
            reads.increment() == 1 ? mission : StubResponse(body: delivered)
        }
        let store = store(for: "E1", server: server)
        await store.load()

        try await store.requestMissionStop()

        #expect(shownStopRequest(store)?.state(at: Self.requestedAt) == .delivered)
    }

    @Test func dropsAReadThatStartedBeforeTheRequest() async throws {
        let gate = StubGate()
        let reads = Counter()
        let server = try server { _, mission in
            switch reads.increment() {
            case 1: mission
            case 2: StubResponse(body: mission.body, gate: gate)
            default: .json("{}", status: 500)
            }
        }
        let store = store(for: "E1", server: server)
        await store.load()

        let olderLoad = Task { await store.load() }
        await gate.waitUntilHeld()
        try await store.requestMissionStop()
        gate.open()
        await olderLoad.value

        #expect(shownStopRequest(store)?.state(at: Self.requestedAt) == .requested)
    }

    @Test func leavesTheMissionAloneWhenTheStopIsRefused() async throws {
        let server = try server(stop: .json(#"{"code":"MISSION_COMPLETE"}"#, status: 409)) { _, mission in mission }
        let store = store(for: "E1", server: server)
        await store.load()
        let shown = store.state

        await #expect(throws: DashClientError.self) {
            try await store.requestMissionStop()
        }

        #expect(store.state == shown)
    }

    @Test func percentEncodesTheTrackersID() async throws {
        let server = StubServer { _ in Self.accepted }
        let store = store(for: "site/PROJ 1", server: server)

        try await store.requestMissionStop()

        #expect(
            server.requests.first?.url.absoluteString
                == "https://dash.doublel.studio/mc/objectives/site%2FPROJ%201/mission/stop"
        )
    }

    /// Serves an epic with a running mission, and `stop` to the POST.
    private func server(
        stop: StubResponse = accepted,
        missionRead: @escaping @Sendable (RecordedRequest, StubResponse) -> StubResponse
    ) throws -> StubServer {
        let objective = try GoldenFixtures.data(named: "objective-epic")
        let mission = StubResponse(body: try GoldenFixtures.data(named: "mission-running-epic"))

        return StubServer { request in
            switch request.url.lastPathComponent {
            case "stop": stop
            case "mission": missionRead(request, mission)
            case "detail": .json("{}", status: 500)
            default: StubResponse(body: objective)
            }
        }
    }

    private func store(for objectiveId: String, server: StubServer) -> ObjectiveDetailStore {
        let token = MemoryTokenStore(token: "fake-token")
        let client = DashClient(
            loadToken: token.loadToken,
            deleteToken: token.deleteToken,
            session: server.makeSession(),
            didSignOut: {}
        )
        return ObjectiveDetailStore(route: ObjectiveRoute(objectiveId: objectiveId), client: client)
    }

    private func shownStopRequest(_ store: ObjectiveDetailStore) -> MissionStopRequest? {
        if case .loaded(let detail, _) = store.state { detail.mission?.stopRequest } else { nil }
    }
}
