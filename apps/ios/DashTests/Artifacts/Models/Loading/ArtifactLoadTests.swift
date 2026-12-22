import Testing

@testable import Dash

struct ArtifactLoadTests {
    @Test(arguments: [
        (ArtifactLoad.loading(.first), ArtifactLoadOutcome.loaded, ArtifactLoad.loaded(.first)),
        (.loading(.first), .notFound, .waitingToRetry),
        (.loading(.first), .failed, .failed),
        (.loading(.retry), .loaded, .loaded(.retry)),
        (.loading(.retry), .notFound, .failed),
        (.loading(.retry), .failed, .failed),
        (.loaded(.first), .failed, .failed),
        (.waitingToRetry, .failed, .waitingToRetry),
        (.failed, .loaded, .failed),
    ])
    func movesOnByHowTheTryEnded(start: ArtifactLoad, outcome: ArtifactLoadOutcome, end: ArtifactLoad) {
        var load = start

        load.record(outcome)

        #expect(load == end)
    }

    @Test(arguments: [
        (ArtifactLoad.waitingToRetry, ArtifactLoad.loading(.retry)),
        (.failed, .failed),
        (.loaded(.first), .loaded(.first)),
    ])
    func retriesOnlyWhileWaitingTo(start: ArtifactLoad, end: ArtifactLoad) {
        var load = start

        load.retry()

        #expect(load == end)
    }
}
