import Foundation

/// The actions flight-rules reports that Dash knows. An item with any other action is shown as written,
/// and never taken for work an agent will do or work that waits on the reader.
nonisolated enum MissionAction: String, Sendable {
    case start
    case merge
    case remediate
    case close
    case wait
    case human
    case none

    /// Whether an agent carries it out by itself.
    var isAgentAction: Bool {
        switch self {
        case .start, .merge, .remediate, .close: true
        case .wait, .human, .none: false
        }
    }

    /// The verb it reads as under what the orchestrator does next; nil for an action that is never listed there.
    var verb: String? {
        switch self {
        case .start: String(localized: "Start")
        case .merge: String(localized: "Merge")
        case .remediate: String(localized: "Fix")
        case .close: String(localized: "Close")
        case .wait: String(localized: "Wait for")
        case .human, .none: nil
        }
    }
}
