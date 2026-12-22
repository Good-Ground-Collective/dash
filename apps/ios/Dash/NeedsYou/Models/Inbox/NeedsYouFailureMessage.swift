import Foundation

/// What to tell the person when Needs you cannot be read or an action is refused.
nonisolated enum NeedsYouFailureMessage {
    /// The message for a question that closed before the reply arrived, or `nil` for any other failure.
    static func closedQuestion(for error: Error) -> String? {
        guard
            case .server(let failure) = error as? DashClientError,
            failure.code == "QUESTION_CLOSED",
            let body = failure.conflictBody,
            let conflict = try? JSONDecoder().decode(NeedsYouQuestionClosed.self, from: body)
        else {
            return nil
        }
        switch conflict.closed.outcome {
        case .answered where conflict.closed.answeredIn == "terminal":
            return String(localized: "Already answered in the terminal")
        case .answered:
            return String(localized: "Already answered")
        case .withdrawn, .cancelled:
            return String(localized: "Expired or withdrawn")
        }
    }

    /// The message for a refused answer or dismiss.
    static func action(for error: Error) -> String {
        if let closed = closedQuestion(for: error) {
            return closed
        }
        if let invalid = error as? AnswerDraftError {
            return invalid.localizedDescription
        }
        if (error as? DashClientError)?.code == "NEEDS_YOU_ITEM_ASKED" {
            return String(localized: "Answer the open question first")
        }
        return serverMessage(for: error) ?? String(localized: "Couldn't reach Dash. Try again.")
    }

    /// The message for a list that could not be read.
    static func load(for error: Error) -> String {
        serverMessage(for: error) ?? String(localized: "Couldn't load Needs you. Pull to try again.")
    }

    /// Mission Control's own words for a 4xx.
    private static func serverMessage(for error: Error) -> String? {
        guard case .server(let failure) = error as? DashClientError, (400..<500).contains(failure.status) else {
            return nil
        }
        return failure.message
    }
}
