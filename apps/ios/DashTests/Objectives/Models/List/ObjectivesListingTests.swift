import Foundation
import Testing

@testable import Dash

struct ObjectivesListingTests {
    private let objectives: Objectives

    init() throws {
        objectives = try ObjectiveFixtures.decode(Objectives.self, from: "objectives-list")
    }

    @Test func judgesOverdueDaysAndStaleSyncsAgainstTheMomentGiven() throws {
        let now = try #require(MissionControlTimestamp.date(from: "2026-12-23T12:00:00Z"))

        let listing = ObjectivesListing(objectives, hasFailed: false, now: now, timeZone: .gmt)

        #expect(listing.entries.map(\.id) == ["PVT_docs", "PVT_launch", "PVT_billing", "E4"])
        #expect(listing.entries.flatMap(\.epics).filter { $0.due?.isOverdue == true }.map(\.id) == ["E2"])
        #expect(listing.connections.map(\.staleSince) == objectives.connections.map(\.lastSyncedAt))
        #expect(!listing.showsEmptyState)
    }

    @Test(arguments: [
        (nil, false, true),
        ("The tracker answered 401.", false, false),
        (nil, true, false),
    ])
    func saysNothingIsActiveOnlyWithoutAnError(lastError: String?, hasFailed: Bool, showsEmptyState: Bool) {
        let connection = Connection(
            id: UUID(),
            provider: "github",
            accountLogin: "acme",
            site: nil,
            lastSyncedAt: nil,
            lastError: lastError,
            truncated: nil,
            droppedKeys: []
        )
        let empty = Objectives(connections: [connection], initiatives: [])

        let listing = ObjectivesListing(empty, hasFailed: hasFailed, now: .now, timeZone: .gmt)

        #expect(listing.showsEmptyState == showsEmptyState)
    }
}
