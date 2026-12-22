import SwiftUI
import WebKit

/// An artifact's frame page in a locked-down web view. Artifacts are untrusted agent-written HTML, so
/// the view shares no cookies or storage with the app, gives the page no way to call into it, and lets
/// it go nowhere else. JavaScript stays on because HTML and Mermaid artifacts need it.
///
/// The page is loaded top-level, since the origin refuses to be framed by anything but Dash's web app.
/// SwiftUI's own `WebView` is not used because `WebPage` cannot refuse pop-up windows.
struct ArtifactViewer: UIViewRepresentable {
    let frameURL: ArtifactFrameURL
    let onOutcome: (ArtifactLoadOutcome) -> Void

    static func webView(delegate: ArtifactViewerCoordinator) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.limitsNavigationsToAppBoundDomains = false

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = delegate
        webView.uiDelegate = delegate
        webView.allowsLinkPreview = false
        return webView
    }

    func makeCoordinator() -> ArtifactViewerCoordinator {
        ArtifactViewerCoordinator(onOutcome: onOutcome)
    }

    func makeUIView(context: Context) -> WKWebView {
        let webView = Self.webView(delegate: context.coordinator)
        context.coordinator.show(frameURL, in: webView)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onOutcome = onOutcome
        context.coordinator.show(frameURL, in: webView)
    }
}

#Preview {
    if let origin = ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary) {
        ArtifactViewer(
            frameURL: ArtifactFrameURL(origin: origin, versionId: UUID(), variantKey: "a", mode: .light),
            onOutcome: { _ in }
        )
    }
}
