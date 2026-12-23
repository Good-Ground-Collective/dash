import Foundation

/// Keeps an artifact on its own page. The content security policy does not stop a page from
/// navigating itself elsewhere, so this is what keeps agent-written HTML from reaching other sites.
nonisolated struct ArtifactNavigationPolicy: Sendable {
    private static let httpsPort = 443

    private let frameURL: URL

    /// - Parameter frameURL: The one page the artifact may show.
    init(frameURL: URL) {
        self.frameURL = frameURL
    }

    /// Only the whole page may move, and only to the frame's own scheme, host, port and path.
    func allows(_ navigation: ArtifactNavigation) -> Bool {
        guard navigation.target == .mainFrame, let url = navigation.url else {
            return false
        }

        return url.scheme == frameURL.scheme
            && url.host() == frameURL.host()
            && (url.port ?? Self.httpsPort) == (frameURL.port ?? Self.httpsPort)
            && url.path(percentEncoded: true) == frameURL.path(percentEncoded: true)
    }
}
