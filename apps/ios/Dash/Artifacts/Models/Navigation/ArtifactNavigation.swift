import Foundation

/// Somewhere a page asks to go.
nonisolated struct ArtifactNavigation: Sendable {
    let url: URL?
    let target: ArtifactNavigationTarget
}
