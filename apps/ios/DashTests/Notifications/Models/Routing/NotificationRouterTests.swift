import Foundation
import Testing

@testable import Dash

struct NotificationRouterTests {
    @Test func holdsARequestUntilItIsFinished() throws {
        let router = NotificationRouter()
        let itemId = UUID()

        router.open(itemId: itemId)
        let request = try #require(router.openRequest)
        router.finish(request)

        #expect(request.itemId == itemId)
        #expect(router.openRequest == nil)
    }

    @Test func finishingAnOlderRequestKeepsTheNewerOne() throws {
        let router = NotificationRouter()
        router.open(itemId: nil)
        let older = try #require(router.openRequest)

        router.open(itemId: nil)
        router.finish(older)

        #expect(router.openRequest != nil)
        #expect(router.openRequest != older)
    }
}
