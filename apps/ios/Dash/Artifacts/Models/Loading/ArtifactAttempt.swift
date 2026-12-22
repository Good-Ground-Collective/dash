/// Which try at loading an artifact this is. There is one retry and no more.
nonisolated enum ArtifactAttempt: Sendable {
    case first
    case retry
}
