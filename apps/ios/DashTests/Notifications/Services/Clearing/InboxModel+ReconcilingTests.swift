import Foundation
import Testing

@testable import Dash

struct InboxModelReconcilingTests {
    private let center = NotificationCenterLog()

    init() {
        center.delivered = [DeliveredNotification(identifier: "gone", deliveredAt: .distantPast)]
    }

    @Test func removesStaleNotificationsAndBadgesTheHeaderCount() async throws {
        let listing = try NeedsYouFixtures.data(named: NeedsYouFixtures.listingName)
        let model = InboxModel.stubbed(by: StubServer { _ in StubResponse(body: listing) })

        await model.refresh(reconciling: center.reconciler)

        #expect(center.removed == [["gone"]])
        #expect(center.badgeCounts == [model.waitingCount])
        #expect(model.waitingCount == 6)
    }

    @Test func aFailedRefreshRemovesNothing() async {
        let model = InboxModel.stubbed(by: StubServer { _ in StubResponse(status: 500) })

        await model.refresh(reconciling: center.reconciler)

        #expect(center.removed.isEmpty)
        #expect(center.badgeCounts.isEmpty)
    }
}
