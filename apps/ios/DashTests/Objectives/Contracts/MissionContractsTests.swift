import Foundation
import Testing

@testable import Dash

struct MissionContractsTests {
    private nonisolated static let requestedAt = Date(timeIntervalSince1970: 1_795_694_400)

    @Test func readsARunningEpicWithAnItemInEveryBucket() throws {
        let mission = try mission(from: "mission-running-epic")

        let status = mission.status
        #expect(status.scope.kind == .epic)
        #expect(status.next == ["merge", "start"])
        #expect(status.counts.startable == status.startable.count)
        #expect(status.inFlight.first?.ticket.status == .inProgress)
        #expect(status.mergeable.first?.pr?.number == 813)
        #expect(status.awaitingHuman.map(\.action) == ["human"])
        #expect(status.blocked.first?.reasons.map(\.code) == ["waiting-on-blocker"])
        #expect(status.done.first?.pr?.state == "merged")
        #expect(status.startable.last?.excludedBy == "subset")
        #expect(mission.stop == nil)
        #expect(mission.reportedAt == Date(timeIntervalSince1970: 1_795_694_340))
    }

    @Test func readsAnInitiativeMission() throws {
        let mission = try mission(from: "mission-initiative")

        #expect(mission.status.scope.kind == .initiative)
        #expect(mission.status.epicInFlight == "662")
    }

    @Test func keepsTheValuesItDoesNotKnowAsWritten() throws {
        let mission = try mission(from: "mission-unknown-action")

        let item = try #require(mission.status.startable.first)
        #expect(item.action == "abandon")
        #expect(mission.status.next == ["abandon"])
        #expect(mission.harness == "next-harness")
        #expect(item.reasons.map(\.code) == ["awaiting-release-window"])
        #expect(item.pr?.state == "queued")
        #expect(item.excludedBy == "frozen")
    }

    @Test func readsACompleteMission() throws {
        let mission = try mission(from: "mission-complete")

        #expect(mission.status.complete)
        #expect(mission.status.epicInFlight == nil)
        #expect(mission.status.next.isEmpty)
        #expect(mission.status.counts.done == 1)
    }

    @Test(
        arguments: [
            ("mission-stop-pending", MissionStop.Delivery.pending),
            ("mission-stop-delivered", .delivered(Date(timeIntervalSince1970: 1_795_694_400))),
            ("mission-stop-expired", .expired(Date(timeIntervalSince1970: 1_795_716_000))),
        ] as [(String, MissionStop.Delivery)]
    )
    func readsAStopAndWhereItGotTo(name: String, delivery: MissionStop.Delivery) throws {
        let stop = try #require(try mission(from: name).stop)

        #expect(stop.requestedAt == Self.requestedAt)
        #expect(stop.delivery == delivery)
    }

    @Test func readsNoMissionAsNil() throws {
        let body = try ObjectiveFixtures.decode(ObjectiveMissionResponse.self, from: "mission-none")

        #expect(body.mission == nil)
    }

    private func mission(from name: String) throws -> ObjectiveMission {
        try #require(try ObjectiveFixtures.decode(ObjectiveMissionResponse.self, from: name).mission)
    }
}
