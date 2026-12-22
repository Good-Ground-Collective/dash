import Foundation
import Testing

@testable import Dash

struct InboxModelReconcilingTests {
    private let center = NotificationCenterLog()
    private let closedPushId = "E0000000-0000-4000-8000-000000000001"

    init() {
        center.delivered = [DeliveredNotification(identifier: closedPushId, deliveredAt: .distantPast)]
    }

    @Test func removesStaleNotificationsAndBadgesTheHeaderCount() async throws {
        let listing = try NeedsYouFixtures.data(named: NeedsYouFixtures.listingName)
        let model = InboxModel.stubbed(by: StubServer { _ in StubResponse(body: listing) })

        await model.refresh(reconciling: center.reconciler)

        #expect(center.removed == [[closedPushId]])
        #expect(center.badgeCounts == [model.waitingCount])
        #expect(model.waitingCount == 6)
    }

    @Test func aFailedRefreshRemovesNothing() async {
        let model = InboxModel.stubbed(by: StubServer { _ in StubResponse(status: 500) })

        await model.refresh(reconciling: center.reconciler)

        #expect(center.removed.isEmpty)
        #expect(center.badgeCounts.isEmpty)
    }

    @Test func aCancelledRefreshRemovesNothing() async throws {
        let listing = try NeedsYouFixtures.data(named: NeedsYouFixtures.listingName)
        let gate = StubGate()
        let model = InboxModel.stubbed(by: StubServer { _ in StubResponse(body: listing, gate: gate) })
        let reconciler = center.reconciler

        let cancelled = Task { await model.refresh(reconciling: reconciler) }
        await gate.waitUntilHeld()
        cancelled.cancel()
        await cancelled.value

        #expect(center.removed.isEmpty)
        #expect(center.badgeCounts.isEmpty)
    }
}
