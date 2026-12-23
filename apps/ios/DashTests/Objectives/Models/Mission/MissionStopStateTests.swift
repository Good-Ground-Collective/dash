import Testing

@testable import Dash

struct MissionStopStateTests {
    @Test(
        arguments: [
            (MissionStopState.notAsked, nil),
            (.requested, "Stop requested"),
            (.delivered, "Stop delivered"),
            (.expired, "Stop expired"),
        ] as [(MissionStopState, String?)]
    )
    func wordsTheStatusLine(state: MissionStopState, line: String?) {
        #expect(state.statusLine == line)
    }
}
