import Foundation
import Testing

@testable import Dash

struct MissionHealthTests {
    private let receivedAt = Date(timeIntervalSince1970: 1_795_694_400)

    @Test(
        arguments: [
            (MissionState.running, 180, MissionHealth.running),
            (.running, 181, .silent),
            (.waiting, 180, .waiting),
            (.waiting, 181, .silent),
            (.complete, 181, .complete),
        ] as [(MissionState, TimeInterval, MissionHealth)]
    )
    func goesSilentOnceTheReportIsOverThreeMinutesOld(
        state: MissionState,
        age: TimeInterval,
        health: MissionHealth
    ) {
        #expect(MissionHealth(state: state, receivedAt: receivedAt, at: receivedAt + age) == health)
    }

    @Test func judgesAMissionByWhenMissionControlReceivedIt() throws {
        let body = try ObjectiveFixtures.decode(ObjectiveMissionResponse.self, from: "mission-running-epic")
        let mission = MissionViewModel(try #require(body.mission))

        let health = mission.health(at: mission.receivedAt + 181)

        #expect(health == .silent)
        #expect(health.label == "Stopped reporting")
    }
}
