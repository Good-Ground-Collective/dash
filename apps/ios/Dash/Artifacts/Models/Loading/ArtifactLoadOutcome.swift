/// How a try at loading an artifact ended.
nonisolated enum ArtifactLoadOutcome: Sendable {
    case loaded
    /// The origin has no such version or variant, at least for now.
    case notFound
    case failed

    /// What an HTTP status says about the load, or nil when the page is still on its way.
    init?(httpStatus: Int) {
        guard httpStatus >= 400 else {
            return nil
        }
        self = httpStatus == 404 ? .notFound : .failed
    }
}
