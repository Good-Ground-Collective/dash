import WebKit

/// The frame a web view was last told to show: its page, where that page may go, and the load that
/// brings it in.
struct ArtifactShownFrame {
    let frameURL: ArtifactFrameURL
    let policy: ArtifactNavigationPolicy
    let navigation: WKNavigation?
}
