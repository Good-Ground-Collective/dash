import Foundation
import OSLog
import Observation

/// One ask on an item's screen: the reply being written and what became of it.
@Observable
final class AskSubmission: Identifiable {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "needs-you")

    let ask: NeedsYouAsk
    var draft: AnswerDraft
    private(set) var state = SubmissionState.ready

    private let send: (NeedsYouAnswerRequest) async throws -> Void

    init(ask: NeedsYouAsk, send: @escaping (NeedsYouAnswerRequest) async throws -> Void) {
        self.ask = ask
        self.draft = AnswerDraft(ask: ask)
        self.send = send
    }

    var id: UUID { ask.questionId }

    func submitAnswers() async {
        guard case .questions(let answers) = draft else { return }
        await submit { () throws(AnswerDraftError) in try answers.answers() }
    }

    func allow() async {
        guard case .permission(let verdict) = draft else { return }
        await submit { () throws(AnswerDraftError) in verdict.allowance() }
    }

    func deny() async {
        guard case .permission(let verdict) = draft else { return }
        await submit { () throws(AnswerDraftError) in try verdict.denial() }
    }

    private func submit(_ makeRequest: () throws(AnswerDraftError) -> NeedsYouAnswerRequest) async {
        guard state.acceptsInput else { return }

        do {
            let request = try makeRequest()
            state = .sending
            try await send(request)
            state = .sent
        } catch is CancellationError {
            state = .ready
        } catch let error as URLError where error.code == .cancelled {
            state = .ready
        } catch {
            Self.logger.error("Answering failed: \(String(describing: error), privacy: .private)")
            if let closed = NeedsYouFailureMessage.closedQuestion(for: error) {
                state = .closed(closed)
            } else {
                state = .failed(NeedsYouFailureMessage.action(for: error))
            }
        }
    }
}
