import Foundation
import Testing

@testable import Dash

struct DashClientBackgroundActionsTests {
    @Test func theSessionGivesUpQuicklyAndPersistsNothing() {
        let configuration = DashClient.makeBackgroundActionSession().configuration

        #expect(configuration.timeoutIntervalForRequest == 10)
        #expect(configuration.timeoutIntervalForResource == 10)
        #expect(configuration.httpCookieStorage == nil)
        #expect(!configuration.httpShouldSetCookies)
        #expect(configuration.urlCache == nil)
        #expect(configuration.urlCredentialStorage == nil)
    }
}
