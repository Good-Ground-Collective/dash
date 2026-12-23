import Foundation
import Testing

@testable import Dash

struct MissionStopSubmissionTests {
    @Test func isReadyAgainOnceTheAskIsTaken() async {
        let submission = MissionStopSubmission {}

        await submission.submit()

        #expect(submission.state == .ready)
    }

    @Test func saysWhyTheAskWasNotTaken() async {
        let submission = MissionStopSubmission { throw DashClientError.invalidResponse }

        await submission.submit()

        #expect(submission.state == .failed("Mission Control didn’t take that. Try again."))
    }

    @Test(arguments: [CancellationError(), URLError(.cancelled)] as [any Error])
    func staysQuietWhenTheAskIsCalledOff(error: any Error) async {
        let submission = MissionStopSubmission { throw error }

        await submission.submit()

        #expect(submission.state == .ready)
    }

    @Test func sendsOnceWhileAnAskIsOnItsWay() async {
        let gate = StubGate()
        let sends = Counter()
        let submission = MissionStopSubmission {
            _ = sends.increment()
            await gate.holdUntilOpened()
        }

        let first = Task { await submission.submit() }
        await gate.waitUntilHeld()
        await submission.submit()

        #expect(submission.state == .sending)

        gate.open()
        await first.value

        #expect(sends.increment() == 2)
    }
}
