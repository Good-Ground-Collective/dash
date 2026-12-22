nonisolated enum PasskeyCeremonyError: Error, Equatable {
    /// The person dismissed the passkey prompt.
    case cancelled
    case failed
}
