import Foundation
import Testing
import WebKit

@testable import Dash

struct ArtifactViewerCoordinatorTests {
    private let coordinator = ArtifactViewerCoordinator(onOutcome: { _ in })
    private let origin: ArtifactOrigin
    private let webView: WKWebView

    init() throws {
        origin = try #require(
            ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: "https://artifacts.invalid"])
        )
        webView = ArtifactViewer.webView(delegate: coordinator)
    }

    /// WebKit skips a delegate method whose signature does not match, which would let every
    /// navigation and permission request through, so each one is looked up by the name WebKit calls.
    @Test(arguments: [
        "webView:decidePolicyForNavigationAction:decisionHandler:",
        "webView:decidePolicyForNavigationResponse:decisionHandler:",
        "webView:didFinishNavigation:",
        "webView:didFailProvisionalNavigation:withError:",
        "webView:didFailNavigation:withError:",
        "webViewWebContentProcessDidTerminate:",
        "webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:",
        "webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:",
        "webView:requestDeviceOrientationAndMotionPermissionForOrigin:initiatedByFrame:decisionHandler:",
        "webView:requestGeolocationPermissionForOrigin:initiatedByFrame:decisionHandler:",
    ])
    func answersWebKit(method: String) {
        #expect(coordinator.responds(to: NSSelectorFromString(method)))
    }

    /// `WKNavigationAction` cannot be built, so a page asks for the window: `window.open` answers
    /// null when `createWebViewWith` returns nil.
    @Test func opensNoPopUpWindow() async throws {
        let refused = try await webView.callAsyncJavaScript(
            "return window.open('https://example.com') === null",
            contentWorld: .page
        )

        #expect(refused as? Bool == true)
    }

    @Test func reloadsWithTheNewModeWhenTheAppearanceChanges() throws {
        coordinator.show(frameURL(mode: .light), in: webView)
        let light = try #require(webView.url)

        coordinator.show(frameURL(mode: .dark), in: webView)
        let dark = try #require(webView.url)

        #expect(light.query()?.contains("mode=light") == true)
        #expect(dark.query()?.contains("mode=dark") == true)
        #expect(nonce(of: light) != nonce(of: dark))
    }

    @Test func leavesTheFrameItAlreadyShows() throws {
        coordinator.show(frameURL(mode: .light), in: webView)
        let first = try #require(webView.url)

        coordinator.show(frameURL(mode: .light), in: webView)

        #expect(webView.url == first)
    }

    private func frameURL(mode: ArtifactMode) -> ArtifactFrameURL {
        ArtifactFrameURL(origin: origin, versionId: UUID(uuid: UUID_NULL), variantKey: "a", mode: mode)
    }

    private func nonce(of url: URL) -> String? {
        URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "nonce" }?.value
    }
}
