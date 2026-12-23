import Foundation
import Testing

@testable import Dash

struct MissionStopRequestTests {
    private nonisolated static let requestedAt = Date(timeIntervalSince1970: 1_795_694_400)
    private nonisolated static let sixHours: TimeInterval = 6 * 60 * 60

    @Test(
        arguments: [
            ("mission-running-epic", 0, MissionStopState.notAsked, true),
            ("mission-complete", 0, .notAsked, false),
            ("mission-stop-pending", 0, .requested, false),
            ("mission-stop-pending", sixHours - 1, .requested, false),
            ("mission-stop-pending", sixHours, .expired, true),
            ("mission-stop-pending", sixHours + 1, .expired, true),
            ("mission-stop-delivered", 0, .delivered, false),
            ("mission-stop-delivered", sixHours, .delivered, false),
            ("mission-stop-expired", 0, .expired, true),
            ("mission-stop-expired", sixHours, .expired, true),
        ] as [(String, TimeInterval, MissionStopState, Bool)]
    )
    func saysWhereAStopStandsAndWhetherToOfferOne(
        fixture: String,
        elapsed: TimeInterval,
        state: MissionStopState,
        canAsk: Bool
    ) throws {
        let request = try request(from: fixture)
        let now = Self.requestedAt.addingTimeInterval(elapsed)

        #expect(request.state(at: now) == state)
        #expect(request.canAsk(at: now) == canAsk)
    }

    @Test(
        arguments: [
            ("mission-running-epic", nil),
            ("mission-stop-pending", requestedAt.addingTimeInterval(sixHours)),
            ("mission-stop-delivered", nil),
            ("mission-stop-expired", nil),
        ] as [(String, Date?)]
    )
    func expiresOnlyWhilePending(fixture: String, expiresAt: Date?) throws {
        #expect(try request(from: fixture).expiresAt == expiresAt)
    }

    @Test func neverOffersAStopOverACompleteMission() {
        let request = MissionStopRequest(
            stop: MissionStop(requestedAt: Self.requestedAt, delivery: .expired(Self.requestedAt)),
            isMissionComplete: true
        )

        #expect(!request.canAsk(at: Self.requestedAt))
    }

    private func request(from fixture: String) throws -> MissionStopRequest {
        let body = try ObjectiveFixtures.decode(ObjectiveMissionResponse.self, from: fixture)
        return MissionViewModel(try #require(body.mission)).stopRequest
    }
}
