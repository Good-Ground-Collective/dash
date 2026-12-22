import Foundation
import OSLog
import Observation

/// Dismissing one item from its screen.
@Observable
final class ItemDismissal {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "needs-you")

    private(set) var state = SubmissionState.ready

    private let send: () async throws -> Void

    init(send: @escaping () async throws -> Void) {
        self.send = send
    }

    func dismiss() async {
        guard state.acceptsInput else { return }
        state = .sending

        do {
            try await send()
            state = .sent
        } catch is CancellationError {
            state = .ready
        } catch let error as URLError where error.code == .cancelled {
            state = .ready
        } catch {
            Self.logger.error("Dismissing failed: \(String(describing: error), privacy: .private)")
            state = .failed(NeedsYouFailureMessage.action(for: error))
        }
    }
}
