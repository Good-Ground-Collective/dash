import Foundation
import Testing

@testable import Dash

struct MissionStopSubmissionTests {
    @Test func isReadyAgainOnceTheAskIsTaken() async {
        let submission = MissionStopSubmission {}

        submission.start()
        await submission.sending?.value

        #expect(submission.state == .ready)
        #expect(submission.sending == nil)
    }

    @Test func saysWhyTheAskWasNotTaken() async {
        let submission = MissionStopSubmission { throw DashClientError.invalidResponse }

        submission.start()
        await submission.sending?.value

        #expect(submission.state == .failed("Mission Control didn’t take that. Try again."))
    }

    @Test(arguments: [CancellationError(), URLError(.cancelled)] as [any Error])
    func staysQuietWhenTheAskIsCalledOff(error: any Error) async {
        let submission = MissionStopSubmission { throw error }

        submission.start()
        await submission.sending?.value

        #expect(submission.state == .ready)
    }

    @Test func sendsOnceWhileAnAskIsOnItsWay() async throws {
        let gate = StubGate()
        let sends = Counter()
        let submission = MissionStopSubmission {
            _ = sends.increment()
            await gate.holdUntilOpened()
        }

        submission.start()
        let first = try #require(submission.sending)
        submission.start()

        #expect(submission.sending == first)

        await gate.waitUntilHeld()
        submission.start()

        #expect(submission.sending == first)
        #expect(submission.state == .sending)

        gate.open()
        await first.value

        #expect(sends.increment() == 2)
        #expect(submission.sending == nil)
    }

    @Test func finishesAConfirmedAskAfterItsOwnerIsGone() async throws {
        let gate = StubGate()
        let delivered = Counter()
        var submission: MissionStopSubmission? = MissionStopSubmission {
            await gate.holdUntilOpened()
            try Task.checkCancellation()
            _ = delivered.increment()
        }
        weak let owner = submission

        submission?.start()
        let sending = try #require(submission?.sending)
        await gate.waitUntilHeld()
        submission = nil

        #expect(owner == nil)

        gate.open()
        await sending.value

        #expect(delivered.increment() == 2)
    }
}
