/// Where the objective's screen has got to.
nonisolated enum ObjectiveDetailState: Sendable, Equatable {
    case loading
    case loaded(ObjectiveDetail, isStale: Bool)
    /// The objective is in none of the reader's trackers.
    case notFound
    case failed
}
