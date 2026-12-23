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

    /// How it reads under what the orchestrator does next; nil for an action that is never listed there.
    var listing: Listing? {
        switch self {
        case .start: Listing(verb: String(localized: "Start")) { String(localized: "Start \($0)") }
        case .merge: Listing(verb: String(localized: "Merge")) { String(localized: "Merge \($0)") }
        case .remediate: Listing(verb: String(localized: "Fix")) { String(localized: "Fix \($0)") }
        case .close: Listing(verb: String(localized: "Close")) { String(localized: "Close \($0)") }
        case .wait: Listing(verb: String(localized: "Wait for")) { String(localized: "Wait for \($0)") }
        case .human: nil
        }
    }

    /// The words of a listed action.
    nonisolated struct Listing: Sendable {
        /// The verb the action's group is labelled with, such as `Merge`.
        let verb: String
        /// The step on one target, such as `Merge #813`.
        let step: @Sendable (String) -> String
    }
}
