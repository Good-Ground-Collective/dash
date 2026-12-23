import Foundation
import Testing

@testable import Dash

struct ConnectionSyncStatusTests {
    private let connection: Connection

    init() throws {
        let objectives = try ObjectiveFixtures.decode(Objectives.self, from: "objectives-list")
        connection = try #require(objectives.connections.first)
    }

    @Test(arguments: [(59 * 60, false), (60 * 60, false), (60 * 60 + 1, true)])
    func isStaleOnlyMoreThanAnHourAfterTheSync(secondsLater: Int, isStale: Bool) throws {
        let lastSyncedAt = try #require(connection.lastSyncedAt)

        let status = ConnectionSyncStatus(connection, now: lastSyncedAt + TimeInterval(secondsLater))

        #expect(status.staleSince == (isStale ? lastSyncedAt : nil))
    }

    @Test func namesTheConnectionThatFailed() {
        let status = ConnectionSyncStatus(connection, now: .now)

        #expect(status.providerName == "GitHub")
        #expect(status.accountLogin == "acme")
        #expect(status.error == "The tracker answered 401. Dash tries again at the next sync.")
    }
}
