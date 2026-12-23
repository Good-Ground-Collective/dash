import Foundation
import Synchronization
import Testing

@testable import Dash

struct ObjectiveDetailStoreTests {
    private nonisolated static let requestedAt = Date(timeIntervalSince1970: 1_795_694_400)

    @Test func readsTheObjectiveItsMissionAndItsProfile() async throws {
        let server = try server(objective: "objective-epic", mission: "mission-running-epic")
        let store = store(for: "E1", server: server)

        await store.load()

        let detail = try #require(loaded(store))
        #expect(detail.summary.id == "E1")
        #expect(detail.mission?.scope == .epic)
        #expect(detail.engineer?.name == "Grace Hopper")
        #expect(
            Set(server.requests.map(\.url.absoluteString)) == [
                "https://dash.doublel.studio/mc/objectives/E1",
                "https://dash.doublel.studio/mc/objectives/E1/mission",
                "https://dash.doublel.studio/mc/objectives/E1/detail",
            ]
        )
    }

    @Test(
        arguments: [
            ("objective-initiative", "mission-initiative", true),
            ("objective-initiative", "mission-running-epic", false),
            ("objective-epic", "mission-initiative", false),
            ("objective-epic", "mission-none", false),
        ]
    )
    func showsAMissionOnlyAtTheObjectivesOwnLevel(objective: String, mission: String, isShown: Bool) async throws {
        let store = store(for: "E1", server: try server(objective: objective, mission: mission))

        await store.load()

        let detail = try #require(loaded(store))
        #expect((detail.mission != nil) == isShown)
    }

    @Test(arguments: [(404, ObjectiveDetailState.notFound), (500, .failed)])
    func saysWhyThereIsNoObjective(status: Int, state: ObjectiveDetailState) async {
        let server = StubServer { _ in .json("{}", status: status) }
        let store = store(for: "E1", server: server)

        await store.load()

        #expect(store.state == state)
    }

    @Test func leavesOutAMissionAndProfileThatCannotBeRead() async throws {
        let objective = try GoldenFixtures.data(named: "objective-epic")
        let server = StubServer { request in
            request.url.lastPathComponent == "E1" ? StubResponse(body: objective) : .json("{}", status: 500)
        }
        let store = store(for: "E1", server: server)

        await store.load()

        let detail = try #require(loaded(store))
        #expect(detail.mission == nil)
        #expect(detail.engineer == nil)
    }

    @Test func showsTheSpinnerOnRetryAndReadsAllThreeAgain() async throws {
        let objective = try GoldenFixtures.data(named: "objective-epic")
        let isDown = Mutex(true)
        let server = StubServer { _ in
            isDown.withLock { $0 } ? .json("{}", status: 500) : StubResponse(body: objective)
        }
        let store = store(for: "E1", server: server)
        await store.load()
        let earlierRequests = server.requests.count

        isDown.withLock { $0 = false }
        store.retry()

        #expect(store.state == .loading)
        #expect(store.retries == 1)

        await store.load()

        #expect(loaded(store) != nil)
        #expect(
            Set(server.requests.dropFirst(earlierRequests).map(\.url.lastPathComponent))
                == ["E1", "mission", "detail"]
        )
    }

    @Test func keepsTheObjectiveOnScreenWhenARefreshFails() async throws {
        let objective = try GoldenFixtures.data(named: "objective-epic")
        let isDown = Mutex(false)
        let server = StubServer { request in
            let fails = isDown.withLock { $0 } || request.url.lastPathComponent != "E1"
            return fails ? .json("{}", status: 500) : StubResponse(body: objective)
        }
        let store = store(for: "E1", server: server)
        await store.load()
        let first = try #require(loaded(store))

        isDown.withLock { $0 = true }
        await store.load()

        #expect(store.state == .loaded(first, isStale: true))
    }

    @Test func keepsTheNewerObjectiveWhenAnOlderReadArrivesLast() async throws {
        let gate = StubGate()
        let older = try GoldenFixtures.data(named: "objective-epic")
        let newer = try GoldenFixtures.data(named: "objective-initiative")
        let objectiveReads = Counter()
        let server = StubServer { request in
            guard request.url.lastPathComponent == "E1" else { return .json("{}", status: 404) }
            return objectiveReads.increment() == 1
                ? StubResponse(body: older, gate: gate) : StubResponse(body: newer)
        }
        let store = store(for: "E1", server: server)

        let olderLoad = Task { await store.load() }
        await gate.waitUntilHeld()
        await store.load()
        let shown = try #require(loaded(store))
        gate.open()
        await olderLoad.value

        #expect(store.state == .loaded(shown, isStale: false))
    }

    @Test func percentEncodesTheTrackersID() async {
        let server = StubServer { _ in .json("{}", status: 404) }
        let store = store(for: "site/PROJ 1", server: server)

        await store.load()

        #expect(
            server.requests.map(\.url.absoluteString)
                .contains("https://dash.doublel.studio/mc/objectives/site%2FPROJ%201")
        )
    }

    @Test func postsWithTheDeviceTokenAndNoBodyThenReadsTheMissionAgain() async throws {
        let server = try StubServer.runningEpicMission { $0 }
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
        let server = try StubServer.runningEpicMission { mission in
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
        let server = try StubServer.runningEpicMission { mission in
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
        let server = try StubServer.runningEpicMission { mission in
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

    @Test(
        arguments: [("MISSION_NOT_FOUND", 404), ("SIGN_IN_REQUIRED", 401), ("SOMETHING_ELSE", 500)]
    )
    func leavesTheMissionAloneWhenTheStopIsRefused(code: String, status: Int) async throws {
        let refusal = StubResponse.json(#"{"code":"\#(code)"}"#, status: status)
        let server = try StubServer.runningEpicMission(stop: refusal) { $0 }
        let store = store(for: "E1", server: server)
        await store.load()
        let shown = store.state
        let earlierRequests = server.requests.count

        await #expect(throws: DashClientError.self) {
            try await store.requestMissionStop()
        }

        #expect(store.state == shown)
        #expect(server.requests.dropFirst(earlierRequests).map(\.method) == ["POST"])
    }

    @Test func readsTheMissionAgainWhenTheStopIsRefusedBecauseItIsComplete() async throws {
        let complete = try GoldenFixtures.data(named: "mission-complete")
        let reads = Counter()
        let refusal = StubResponse.json(#"{"code":"MISSION_COMPLETE"}"#, status: 409)
        let server = try StubServer.runningEpicMission(stop: refusal) { mission in
            reads.increment() == 1 ? mission : StubResponse(body: complete)
        }
        let store = store(for: "E1", server: server)
        await store.load()

        let error = await #expect(throws: DashClientError.self) {
            try await store.requestMissionStop()
        }

        #expect(error?.code == "MISSION_COMPLETE")
        #expect(shownStopRequest(store)?.canAsk(at: Self.requestedAt) == false)
    }

    @Test func percentEncodesTheTrackersIDInAStop() async throws {
        let server = StubServer { _ in .acceptedStop }
        let store = store(for: "site/PROJ 1", server: server)

        try await store.requestMissionStop()

        #expect(
            server.requests.first?.url.absoluteString
                == "https://dash.doublel.studio/mc/objectives/site%2FPROJ%201/mission/stop"
        )
    }

    private func server(objective: String, mission: String) throws -> StubServer {
        let objective = try GoldenFixtures.data(named: objective)
        let mission = try GoldenFixtures.data(named: mission)
        let profile = try GoldenFixtures.data(named: "objective-detail-epic")

        return StubServer { request in
            switch request.url.lastPathComponent {
            case "mission": StubResponse(body: mission)
            case "detail": StubResponse(body: profile)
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

    private func loaded(_ store: ObjectiveDetailStore) -> ObjectiveDetail? {
        if case .loaded(let detail, false) = store.state { detail } else { nil }
    }

    private func shownStopRequest(_ store: ObjectiveDetailStore) -> MissionStopRequest? {
        if case .loaded(let detail, _) = store.state { detail.mission?.stopRequest } else { nil }
    }
}
