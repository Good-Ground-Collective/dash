import Foundation
import Testing

@testable import Dash

struct AppDelegateTests {
    @Test func answersTheSilentPushCallbackIOSLooksFor() {
        let selector = NSSelectorFromString("application:didReceiveRemoteNotification:fetchCompletionHandler:")

        #expect(AppDelegate.instancesRespond(to: selector))
    }
}
