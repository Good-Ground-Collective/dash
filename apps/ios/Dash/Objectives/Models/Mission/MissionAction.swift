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

    /// What flight-rules writes for a ticket with nothing to do. It is part of the vocabulary but is no action.
    private static let nothingToDo = "none"

    /// Whether a reported action is in the vocabulary.
    static func isKnown(_ reported: String) -> Bool {
        reported == nothingToDo || MissionAction(rawValue: reported) != nil
    }

    /// Whether an agent carries it out by itself.
    var isAgentAction: Bool {
        switch self {
        case .start, .merge, .remediate, .close: true
        case .wait, .human: false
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
        case .human: nil
        }
    }

    /// The step as it reads under what the orchestrator does next, such as `Merge #813`; nil for an action that is
    /// never listed there.
    func step(_ target: String) -> String? {
        switch self {
        case .start: String(localized: "Start \(target)")
        case .merge: String(localized: "Merge \(target)")
        case .remediate: String(localized: "Fix \(target)")
        case .close: String(localized: "Close \(target)")
        case .wait: String(localized: "Wait for \(target)")
        case .human: nil
        }
    }
}
