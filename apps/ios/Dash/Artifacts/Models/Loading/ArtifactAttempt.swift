/// Which try at loading an artifact this is. There are two retries and no more: a quick one, then one
/// late enough to be answered afresh.
nonisolated enum ArtifactAttempt: Sendable {
    case first
    case quickRetry
    case lastRetry

    /// How long to wait before making this try.
    var delay: Duration {
        switch self {
        case .first: .zero
        case .quickRetry: .seconds(2)
        case .lastRetry: .seconds(10)
        }
    }

    /// The try to make when this one finds nothing, or nil when it is time to give up.
    var next: ArtifactAttempt? {
        switch self {
        case .first: .quickRetry
        case .quickRetry: .lastRetry
        case .lastRetry: nil
        }
    }
}
