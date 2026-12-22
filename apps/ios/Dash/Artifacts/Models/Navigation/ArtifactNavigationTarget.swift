/// Which frame a navigation would load into.
nonisolated enum ArtifactNavigationTarget: Sendable {
    /// The whole page.
    case mainFrame
    /// A frame inside the page.
    case subframe
    /// No frame yet, as for a `target="_blank"` link: it would need a new window.
    case newWindow
}
