/// Where showing an artifact has got to.
///
/// The origin remembers "not found" for 10 seconds, so a version that was just accepted can be
/// missing for a moment. A first try that finds nothing is therefore tried once more.
nonisolated enum ArtifactLoad: Hashable, Sendable {
    case loading(ArtifactAttempt)
    case waitingToRetry
    case loaded(ArtifactAttempt)
    case failed

    static let retryDelay = Duration.seconds(2)

    /// Takes in how a try ended. Nothing changes once the load has failed or is waiting to retry.
    mutating func record(_ outcome: ArtifactLoadOutcome) {
        switch (self, outcome) {
        case (.loading(let attempt), .loaded):
            self = .loaded(attempt)
        case (.loading(.first), .notFound):
            self = .waitingToRetry
        case (.loading, .notFound), (.loading, .failed), (.loaded, .notFound), (.loaded, .failed):
            self = .failed
        case (.loaded, .loaded), (.waitingToRetry, _), (.failed, _):
            break
        }
    }

    mutating func retry() {
        guard self == .waitingToRetry else {
            return
        }
        self = .loading(.retry)
    }
}
