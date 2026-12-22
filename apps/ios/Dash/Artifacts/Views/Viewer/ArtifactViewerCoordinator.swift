import WebKit

/// Loads an artifact into its web view and holds it there: no leaving the frame's page, no new
/// windows, and every request for a permission on the phone is refused.
final class ArtifactViewerCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
    var onOutcome: (ArtifactLoadOutcome) -> Void

    private var shown: ArtifactShownFrame?

    init(onOutcome: @escaping (ArtifactLoadOutcome) -> Void) {
        self.onOutcome = onOutcome
    }

    /// Loads the frame under a new nonce, unless it is the one already shown.
    func show(_ frameURL: ArtifactFrameURL, in webView: WKWebView) {
        guard frameURL != shown?.frameURL else {
            return
        }

        let url = frameURL.url(nonce: UUID())
        shown = ArtifactShownFrame(
            frameURL: frameURL,
            policy: ArtifactNavigationPolicy(frameURL: url),
            navigation: webView.load(URLRequest(url: url))
        )
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        let target: ArtifactNavigationTarget =
            switch navigationAction.targetFrame?.isMainFrame {
            case true?: .mainFrame
            case false?: .subframe
            case nil: .newWindow
            }
        let requested = ArtifactNavigation(url: navigationAction.request.url, target: target)
        return shown?.policy.allows(requested) == true ? .allow : .cancel
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse
    ) async -> WKNavigationResponsePolicy {
        guard
            navigationResponse.isForMainFrame,
            let response = navigationResponse.response as? HTTPURLResponse,
            let outcome = ArtifactLoadOutcome(httpStatus: response.statusCode)
        else {
            return .allow
        }
        onOutcome(outcome)
        return .cancel
    }

    func webView(_ webView: WKWebView, didFinish finished: WKNavigation?) {
        guard let finished, finished === shown?.navigation else {
            return
        }
        onOutcome(.loaded)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation failed: WKNavigation?, withError error: any Error) {
        report(error, from: failed)
    }

    func webView(_ webView: WKWebView, didFail failed: WKNavigation?, withError error: any Error) {
        report(error, from: failed)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        onOutcome(.failed)
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        nil
    }

    func webView(
        _ webView: WKWebView,
        decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
        initiatedBy frame: WKFrameInfo,
        type: WKMediaCaptureType
    ) async -> WKPermissionDecision {
        .deny
    }

    func webView(
        _ webView: WKWebView,
        requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
    ) {
        decisionHandler(.deny)
    }

    func webView(
        _ webView: WKWebView,
        requestGeolocationPermissionFor origin: WKSecurityOrigin,
        initiatedBy frame: WKFrameInfo
    ) async -> WKPermissionDecision {
        .deny
    }

    private func report(_ error: any Error, from failed: WKNavigation?) {
        guard let failed, failed === shown?.navigation, !error.isCancellation else {
            return
        }
        onOutcome(.failed)
    }
}
