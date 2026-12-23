import Foundation
import OSLog
import Observation

/// Asking the mission on screen to stop.
@Observable
final class MissionStopSubmission {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "objectives")

    private(set) var state = State.ready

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
    func submit() async {
        guard state != .sending else { return }
        state = .sending

        do {
            try await send()
            state = .ready
        } catch let error where error.isCancellation {
            state = .ready
        } catch {
            Self.logger.error("Asking a mission to stop failed: \(String(describing: error), privacy: .private)")
            state = .failed(MissionStopFailureMessage.text(for: error))
        }
    }
}
