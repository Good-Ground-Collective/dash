/// Where an answer or a dismissal stands.
nonisolated enum SubmissionState: Equatable, Sendable {
    case ready
    case sending
    case failed(String)
    /// The question closed before the reply arrived, so there is nothing left to send.
    case closed(String)
    case sent

    /// Whether the person can still act.
    var acceptsInput: Bool {
        switch self {
        case .ready, .failed: true
        case .sending, .closed, .sent: false
        }
    }
}
