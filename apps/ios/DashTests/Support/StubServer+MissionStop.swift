import Foundation

@testable import Dash

extension StubServer {
    /// Serves an epic with a running mission, and `stop` to the POST. Each read of the mission gets what
    /// `missionRead` makes of the running one.
    static func runningEpicMission(
        stop: StubResponse = .acceptedStop,
        missionRead: @escaping @Sendable (StubResponse) -> StubResponse
    ) throws -> StubServer {
        let objective = try GoldenFixtures.data(named: "objective-epic")
        let mission = StubResponse(body: try GoldenFixtures.data(named: "mission-running-epic"))

        return StubServer { request in
            switch request.url.lastPathComponent {
            case "stop": stop
            case "mission": missionRead(mission)
            case "detail": .json("{}", status: 500)
            default: StubResponse(body: objective)
            }
        }
    }
}
