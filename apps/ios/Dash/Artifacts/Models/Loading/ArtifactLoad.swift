/// Where showing an artifact has got to.
///
/// A version that was just accepted can be missing for a moment, and the origin remembers "not found"
/// for 10 seconds from the first time it looked; asking again meanwhile does not extend that. So a try
/// that finds nothing is made again, soon at first and then late enough that the last try comes more
/// than 10 seconds after the first one found nothing.
nonisolated enum ArtifactLoad: Hashable, Sendable {
    case loading(ArtifactAttempt)
    /// Nothing was found yet, and this is the try to make after its delay.
    case waitingToRetry(ArtifactAttempt)
    case loaded(ArtifactAttempt)
    case failed

    /// Takes in how a try ended. Nothing changes once the load has failed or is waiting to retry.
    mutating func record(_ outcome: ArtifactLoadOutcome) {
        switch (self, outcome) {
        case (.loading(let attempt), .loaded):
            self = .loaded(attempt)
        case (.loading(let attempt), .notFound):
            self = attempt.next.map(ArtifactLoad.waitingToRetry) ?? .failed
        case (.loading, .failed), (.loaded, .notFound), (.loaded, .failed):
            self = .failed
        case (.loaded, .loaded), (.waitingToRetry, _), (.failed, _):
            break
        }
    }

    mutating func retry() {
        guard case .waitingToRetry(let attempt) = self else {
            return
        }
        self = .loading(attempt)
    }
}
