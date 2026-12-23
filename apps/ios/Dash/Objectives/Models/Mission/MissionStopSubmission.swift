import Foundation
import OSLog
import Observation

/// Asking the mission on screen to stop.
@Observable
final class MissionStopSubmission {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "objectives")

    private(set) var state = State.ready

    /// The ask on its way, if there is one. A confirmed stop is never cancelled, so it still reaches Mission Control
    /// after the person leaves the screen.
    private(set) var sending: Task<Void, Never>?

    private let send: () async throws -> Void

    nonisolated enum State: Sendable, Equatable {
        case ready
        case sending
        case failed(String)
    }

    init(send: @escaping () async throws -> Void) {
        self.send = send
    }

    /// Does nothing while an earlier ask is still on its way.
    func start() {
        guard sending == nil else { return }
        state = .sending

        sending = Task { [weak self, send] in
            let outcome = await Self.outcome(of: send)
            self?.finish(with: outcome)
        }
    }

    private static func outcome(of send: () async throws -> Void) async -> State {
        do {
            try await send()
            return .ready
        } catch let error where error.isCancellation {
            return .ready
        } catch {
            logger.error("Asking a mission to stop failed: \(String(describing: error), privacy: .private)")
            return .failed(MissionStopFailureMessage.text(for: error))
        }
    }

    private func finish(with outcome: State) {
        state = outcome
        sending = nil
    }
}
