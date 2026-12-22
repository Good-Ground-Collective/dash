import Foundation
import Testing

@testable import Dash

struct ApnsEnvironmentTests {
    @Test(arguments: [
        ("sandbox", ApnsEnvironment.sandbox),
        ("production", .production),
        ("development", nil),
        ("", nil),
    ])
    func readsTheEnvironmentNamedInInfoPlist(name: String, expected: ApnsEnvironment?) {
        #expect(ApnsEnvironment(infoDictionary: ["DashAPNsEnvironment": name]) == expected)
    }

    @Test func readsNothingWhenInfoPlistDoesNotNameOne() {
        #expect(ApnsEnvironment(infoDictionary: [:]) == nil)
    }

    @Test func theDebugBuildIsSandbox() {
        #expect(ApnsEnvironment(infoDictionary: Bundle.main.infoDictionary) == .sandbox)
    }
}
