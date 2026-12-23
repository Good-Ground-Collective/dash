import Foundation

/// The six buckets every ticket of a mission falls into, in the vocabulary's order.
nonisolated enum MissionBucketKey: CaseIterable, Sendable {
    case startable
    case inFlight
    case mergeable
    case awaitingHuman
    case blocked
    case done

    var label: String {
        switch self {
        case .startable: String(localized: "Startable")
        case .inFlight: String(localized: "In flight")
        case .mergeable: String(localized: "Mergeable")
        case .awaitingHuman: String(localized: "Waiting on you")
        case .blocked: String(localized: "Blocked")
        case .done: String(localized: "Done")
        }
    }

    var tone: PillTone {
        switch self {
        case .startable, .inFlight, .blocked: .muted
        case .mergeable, .done: .ok
        case .awaitingHuman: .warn
        }
    }

    func count(in status: MissionStatus) -> Int {
        switch self {
        case .startable: status.counts.startable
        case .inFlight: status.counts.inFlight
        case .mergeable: status.counts.mergeable
        case .awaitingHuman: status.counts.awaitingHuman
        case .blocked: status.counts.blocked
        case .done: status.counts.done
        }
    }

    func items(in status: MissionStatus) -> [MissionItem] {
        switch self {
        case .startable: status.startable
        case .inFlight: status.inFlight
        case .mergeable: status.mergeable
        case .awaitingHuman: status.awaitingHuman
        case .blocked: status.blocked
        case .done: status.done
        }
    }
}
