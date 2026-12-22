import Foundation
import Testing

@testable import Dash

struct HomeViewTests {
    @Test func titleMatchesHostedAppName() {
        #expect(HomeView.title == Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String)
    }

    @Test func runsHostedInDashApp() {
        #expect(Bundle.main.bundleIdentifier == "studio.doublel.dash")
    }
}
