import Foundation
import Testing

@testable import Dash

struct NotificationReconcilerTests {
    private let askedAt = Date(timeIntervalSince1970: 1_000)

    @Test(arguments: NeedsYouFixtures.itemNames)
    func keepsAnOpenItemsNotification(name: String) throws {
        let item = try NeedsYouFixtures.item(named: name)
        let identifier = try #require(item.itemId).uuidString.lowercased()

        #expect(stale([identifier], openItems: [item]) == [])
    }

    @Test func keepsAnOpenAsksNotification() throws {
        let item = try NeedsYouFixtures.item(named: "needs-input-permission-ask")
        let questionId = try #require(item.openAsks.first).questionId.uuidString.lowercased()

        #expect(stale([questionId], openItems: [item]) == [])
    }

    @Test func removesWhatNoOpenItemOrAskBacks() throws {
        let open = try NeedsYouFixtures.item(named: "needs-input-permission-ask")
        let closed = try NeedsYouFixtures.item(named: "major-break")
        let openId = try #require(open.itemId).uuidString.lowercased()
        let closedId = try #require(closed.itemId).uuidString.lowercased()
        let fallbackNotice = "answer-failed-\(openId.uppercased())"

        #expect(stale([openId, closedId, fallbackNotice], openItems: [open]) == [closedId])
    }

    @Test(arguments: ["answer-failed-A0000000-0000-4000-8000-000000000001", "answer-failed", "unrecognised"])
    func keepsANotificationThatIsNotAServerPush(identifier: String) {
        #expect(stale([identifier], openItems: []) == [])
    }

    @Test func keepsWhatArrivedAfterTheListWasAskedFor() {
        let late = DeliveredNotification(
            identifier: "B0000000-0000-4000-8000-000000000002",
            deliveredAt: askedAt.addingTimeInterval(1)
        )
        let early = DeliveredNotification(
            identifier: "B0000000-0000-4000-8000-000000000001",
            deliveredAt: askedAt.addingTimeInterval(-1)
        )

        let identifiers = NotificationReconciler.staleIdentifiers(
            among: [late, early],
            openItems: [],
            askedAt: askedAt
        )

        #expect(identifiers == [early.identifier])
    }

    private func stale(_ identifiers: [String], openItems: [NeedsYouItem]) -> [String] {
        NotificationReconciler.staleIdentifiers(
            among: identifiers.map { DeliveredNotification(identifier: $0, deliveredAt: .distantPast) },
            openItems: openItems,
            askedAt: askedAt
        )
    }
}
