import Foundation
import Testing
import WebKit

@testable import Dash

struct ArtifactViewerTests {
    private let coordinator = ArtifactViewerCoordinator(onOutcome: { _ in })

    @Test func sharesNothingWithTheAppAndAddsNoScripts() {
        let configuration = ArtifactViewer.webView(delegate: coordinator).configuration

        #expect(!configuration.websiteDataStore.isPersistent)
        #expect(configuration.userContentController.userScripts.isEmpty)
        #expect(configuration.defaultWebpagePreferences.allowsContentJavaScript)
        #expect(!configuration.limitsNavigationsToAppBoundDomains)
        #expect(Bundle.main.object(forInfoDictionaryKey: "WKAppBoundDomains") == nil)
    }

    @Test func guardsNavigationAndPopUps() {
        let webView = ArtifactViewer.webView(delegate: coordinator)

        #expect(webView.navigationDelegate === coordinator)
        #expect(webView.uiDelegate === coordinator)
    }
}
