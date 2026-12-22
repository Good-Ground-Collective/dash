import Foundation

/// A reply Mission Control would refuse, caught before it is sent.
nonisolated enum AnswerDraftError: LocalizedError, Equatable {
    case unanswered(header: String)
    case labelLength(header: String)
    case otherTooLong(header: String)
    case noteTooLong

    var errorDescription: String? {
        switch self {
        case .unanswered(let header):
            String(localized: "Choose an option or type an answer for \(header).")
        case .labelLength(let header):
            String(localized: "An option chosen for \(header) can't be sent. Open it in Dash.")
        case .otherTooLong(let header):
            String(localized: "The answer for \(header) is over \(AnswerLimits.freeText.formatted()) characters.")
        case .noteTooLong:
            String(localized: "The note is over \(AnswerLimits.freeText.formatted()) characters.")
        }
    }
}
