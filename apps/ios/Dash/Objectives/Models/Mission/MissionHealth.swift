import Foundation

/// How alive a mission looks at a given moment.
nonisolated enum MissionHealth: Sendable, Equatable {
    case running
    case waiting
    case complete
    /// The mission has stopped reporting.
    case silent

    /// Three missed reports: reporters send about once a minute.
    private static let silenceLimit: TimeInterval = 3 * 60

    /// A complete mission stays complete however long ago it reported.
    ///
    /// - Parameters:
    ///   - receivedAt: When Mission Control got the newest report.
    ///   - now: The moment to judge it at. A report exactly three minutes old is not yet silent.
    init(state: MissionState, receivedAt: Date, at now: Date) {
        if state != .complete && now.timeIntervalSince(receivedAt) > Self.silenceLimit {
            self = .silent
            return
        }
        switch state {
        case .running: self = .running
        case .waiting: self = .waiting
        case .complete: self = .complete
        }
    }

    var label: String {
        switch self {
        case .running: String(localized: "Running")
        case .waiting: String(localized: "Waiting on you")
        case .complete: String(localized: "Complete")
        case .silent: String(localized: "Stopped reporting")
        }
    }

    var tone: PillTone {
        switch self {
        case .running, .complete: .ok
        case .waiting: .warn
        case .silent: .bad
        }
    }
}
