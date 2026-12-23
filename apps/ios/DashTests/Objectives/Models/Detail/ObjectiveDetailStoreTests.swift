import Foundation
import Synchronization
import Testing

@testable import Dash

struct ObjectiveDetailStoreTests {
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
}
