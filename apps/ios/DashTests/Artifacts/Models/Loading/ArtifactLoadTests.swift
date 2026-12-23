import Testing

@testable import Dash

struct ArtifactLoadTests {
    @Test(arguments: [
        (ArtifactLoad.loading(.first), ArtifactLoadOutcome.loaded, ArtifactLoad.loaded(.first)),
        (.loading(.first), .notFound, .waitingToRetry(.quickRetry)),
        (.loading(.first), .failed, .failed),
        (.loading(.quickRetry), .loaded, .loaded(.quickRetry)),
        (.loading(.quickRetry), .notFound, .waitingToRetry(.lastRetry)),
        (.loading(.quickRetry), .failed, .failed),
        (.loading(.lastRetry), .loaded, .loaded(.lastRetry)),
        (.loading(.lastRetry), .notFound, .failed),
        (.loading(.lastRetry), .failed, .failed),
        (.loaded(.first), .failed, .failed),
        (.waitingToRetry(.quickRetry), .failed, .waitingToRetry(.quickRetry)),
        (.failed, .loaded, .failed),
    ])
    func movesOnByHowTheTryEnded(start: ArtifactLoad, outcome: ArtifactLoadOutcome, end: ArtifactLoad) {
        var load = start

        load.record(outcome)

        #expect(load == end)
    }

    @Test(arguments: [
        (ArtifactLoad.waitingToRetry(.quickRetry), ArtifactLoad.loading(.quickRetry)),
        (.waitingToRetry(.lastRetry), .loading(.lastRetry)),
        (.failed, .failed),
        (.loaded(.first), .loaded(.first)),
    ])
    func retriesOnlyWhileWaitingTo(start: ArtifactLoad, end: ArtifactLoad) {
        var load = start

        load.retry()

        #expect(load == end)
    }

    @Test func keepsTryingUntilTheOriginHasForgottenTheVersionWasMissing() {
        var load = ArtifactLoad.loading(.first)
        var waited = Duration.zero

        load.record(.notFound)
        while case .waitingToRetry(let attempt) = load {
            waited += attempt.delay
            load.retry()
            load.record(.notFound)
        }

        #expect(load == .failed)
        #expect(waited > .seconds(10))
    }
}
