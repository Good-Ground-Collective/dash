import Foundation

/// The request to stop a mission: where it stands at a given moment, and whether it may be asked for.
nonisolated struct MissionStopRequest: Sendable, Equatable {
    /// How long a stop may wait for delivery before it expires. Mission Control enforces it and doesn't send the
    /// moment, so the number is repeated in `apps/mission-control/src/missions/contracts/mission-stop.ts`, in
    /// `apps/web/src/lib/objectives/mission/mission-stop.ts` and here.
    private static let expiry: TimeInterval = 6 * 60 * 60

    /// The latest stop asked for.
    let stop: MissionStop?
    let isMissionComplete: Bool

    /// When a pending stop expires on its own; nil once it was delivered or expired, or when none was asked for.
    var expiresAt: Date? {
        guard let stop, stop.delivery == .pending else { return nil }
        return stop.requestedAt.addingTimeInterval(Self.expiry)
    }

    /// A pending stop past its expiry reads as expired before any new read of the mission says so.
    func state(at now: Date) -> MissionStopState {
        guard let stop else { return .notAsked }
        if let expiresAt, now >= expiresAt { return .expired }

        switch stop.delivery {
        case .delivered: return .delivered
        case .expired: return .expired
        case .pending: return .requested
        }
    }

    /// Not over a complete mission, and not while a stop is waiting or delivered.
    func canAsk(at now: Date) -> Bool {
        let state = state(at: now)
        return !isMissionComplete && (state == .notAsked || state == .expired)
    }
}
