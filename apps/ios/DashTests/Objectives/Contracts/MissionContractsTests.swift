import Foundation
import Testing

@testable import Dash

struct MissionContractsTests {
    private let requestedAt = Date(timeIntervalSince1970: 1_795_694_400)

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

    @Test func readsAPendingStop() throws {
        let stop = try #require(try mission(from: "mission-stop-pending").stop)

        #expect(stop.requestedAt == requestedAt)
        #expect(stop.delivery == .pending)
    }

    @Test func readsADeliveredStop() throws {
        let stop = try #require(try mission(from: "mission-stop-delivered").stop)

        #expect(stop.delivery == .delivered(requestedAt))
    }

    @Test func readsAnExpiredStop() throws {
        let stop = try #require(try mission(from: "mission-stop-expired").stop)

        #expect(stop.delivery == .expired(Date(timeIntervalSince1970: 1_795_716_000)))
    }

    @Test func readsNoMissionAsNil() throws {
        let body = try ObjectiveFixtures.decode(ObjectiveMissionResponse.self, from: "mission-none")

        #expect(body.mission == nil)
    }

    private func mission(from name: String) throws -> ObjectiveMission {
        try #require(try ObjectiveFixtures.decode(ObjectiveMissionResponse.self, from: name).mission)
    }
}
