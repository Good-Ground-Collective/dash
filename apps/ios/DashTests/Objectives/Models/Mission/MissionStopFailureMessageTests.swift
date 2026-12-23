import Testing

@testable import Dash

struct MissionStopFailureMessageTests {
    private nonisolated static let generic = "Mission Control didn’t take that. Try again."

    @Test(
        arguments: [
            ("SIGN_IN_REQUIRED", "Sign in again to ask the mission to stop."),
            ("MISSION_NOT_FOUND", "No mission is running over this objective."),
            ("MISSION_COMPLETE", "This mission is already complete."),
            ("SOMETHING_ELSE", generic),
            (nil, generic),
        ] as [(String?, String)]
    )
    func wordsEachRefusal(code: String?, message: String) {
        let error = DashClientError.server(
            .init(status: 409, code: code, message: "Server words", retryAfterSeconds: nil, conflictBody: nil)
        )

        #expect(MissionStopFailureMessage.text(for: error) == message)
    }

    @Test func wordsAFailureThatNeverReachedMissionControl() {
        #expect(MissionStopFailureMessage.text(for: DashClientError.invalidResponse) == Self.generic)
    }
}
