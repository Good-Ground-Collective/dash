/// Which frame a navigation would load into.
nonisolated enum ArtifactNavigationTarget: Sendable {
    case mainFrame
    case subframe
    /// No frame yet, as for a `target="_blank"` link: it would need a new window.
    case newWindow
}
