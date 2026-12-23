import Foundation
import OSLog
import Observation

/// One objective with its mission and profile, read together. Each read fails on its own: without the objective
/// there is nothing to show, while a missing mission or profile only leaves its part out.
@Observable
final class ObjectiveDetailStore {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "objectives")

    private(set) var state = ObjectiveDetailState.loading

    private let route: ObjectiveRoute
    private let client: DashClient
    private var startedLoads = 0
    private var appliedLoad = 0

    init(route: ObjectiveRoute, client: DashClient) {
        self.route = route
        self.client = client
    }

    /// Reads all three again. A failed objective read keeps the objective already on screen, marked stale. A
    /// slower, older read never replaces a newer one.
    func load() async {
        startedLoads += 1
        let load = startedLoads

        do {
            async let response = client.objective(at: route)
            async let mission = optional("mission") { try await client.mission(over: route) }
            async let profile = optional("detail") { try await client.profile(of: route) }
            let detail = try await ObjectiveDetail(objective: response.objective, mission: mission, profile: profile)

            apply(.loaded(detail, isStale: false), from: load)
        } catch let error where error.isCancellation {
            return
        } catch let error as DashClientError where error.status == 404 {
            apply(.notFound, from: load)
        } catch {
            Self.logger.error("Loading an objective failed: \(String(describing: error), privacy: .private)")
            apply(stateAfterFailure, from: load)
        }
    }

    /// Shows the spinner again while a failed first load is retried.
    func retry() async {
        state = .loading
        await load()
    }

    private var stateAfterFailure: ObjectiveDetailState {
        switch state {
        case .loaded(let detail, _): .loaded(detail, isStale: true)
        case .loading, .notFound, .failed: .failed
        }
    }

    private func apply(_ newState: ObjectiveDetailState, from load: Int) {
        guard load > appliedLoad else { return }
        appliedLoad = load
        state = newState
    }

    private func optional<Value>(_ name: String, read: () async throws -> Value?) async throws -> Value? {
        do {
            return try await read()
        } catch let error where error.isCancellation {
            throw error
        } catch {
            Self.logger.error(
                "Loading an objective's \(name, privacy: .public) failed: \(String(describing: error), privacy: .private)"
            )
            return nil
        }
    }
}
