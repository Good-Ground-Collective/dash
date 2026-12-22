import Foundation
import Testing

@testable import Dash

struct HomeViewTests {
    @Test func titleMatchesHostedAppName() {
        #expect(HomeView.title == "Dash")
        #expect(Bundle.main.bundleIdentifier == "studio.doublel.dash")
    }
}
