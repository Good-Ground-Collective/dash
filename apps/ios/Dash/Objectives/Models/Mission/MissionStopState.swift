import Foundation

/// Where a request to stop the mission stands. Dash only ever asks: the orchestrator stops by itself.
nonisolated enum MissionStopState: Sendable, Equatable {
    case notAsked
    case requested
    /// Written to the session's inbox.
    case delivered
    /// Given up on after waiting too long for delivery.
    case expired

    /// Nil when no stop was asked for.
    var statusLine: String? {
        switch self {
        case .notAsked: nil
        case .requested: String(localized: "Stop requested")
        case .delivered: String(localized: "Stop delivered")
        case .expired: String(localized: "Stop expired")
        }
    }
}
