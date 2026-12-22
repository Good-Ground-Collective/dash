import Foundation
import Testing

@testable import Dash

struct ClearPushHandlerTests {
    private let center = NotificationCenterLog()

    @Test func removesTheNamedNotificationsAndBadgesWhatIsCounted() async throws {
        let items = try ["major-break", "stopped-responding"].map(NeedsYouFixtures.item(named:))
        let handler = ClearPushHandler(reconciler: center.reconciler, openItems: { items })

        await handler.run(["first", "second"])

        #expect(center.removed == [["first", "second"]])
        #expect(center.badgeCounts == [1])
    }

    @Test func stillRemovesWhenTheListCannotBeRead() async {
        let handler = ClearPushHandler(
            reconciler: center.reconciler,
            openItems: { throw URLError(.notConnectedToInternet) }
        )

        await handler.run(["first"])

        #expect(center.removed == [["first"]])
        #expect(center.badgeCounts.isEmpty)
    }

    @Test func ignoresAPushThatNamesNothing() async {
        let handler = ClearPushHandler(reconciler: center.reconciler, openItems: { [] })

        await handler.run(nil)

        #expect(center.removed.isEmpty)
        #expect(center.badgeCounts.isEmpty)
    }
}
