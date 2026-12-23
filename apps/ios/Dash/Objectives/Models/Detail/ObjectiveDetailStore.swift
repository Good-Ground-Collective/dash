import Foundation
import OSLog
import Observation

/// One objective with its mission and profile, read together. Each read fails on its own: without the objective
/// there is nothing to show, while a missing mission or profile only leaves its part out.
@Observable
final class ObjectiveDetailStore {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "objectives")

    private(set) var state = ObjectiveDetailState.loading
    /// How many retries were asked for. The screen's load task starts again when it changes.
    private(set) var retries = 0

    private let route: ObjectiveRoute
    private let client: DashClient
    private let now: () -> Date
    private var startedLoads = 0
    private var appliedLoad = 0

    init(route: ObjectiveRoute, client: DashClient, now: @escaping () -> Date = { Date.now }) {
        self.route = route
        self.client = client
        self.now = now
    }

    /// Reads all three again. A failed objective read keeps the objective already on screen, marked stale. A
    /// slower, older read never replaces a newer one.
    func load() async {
        startedLoads += 1
        let load = startedLoads

        do {
            async let response = client.objective(at: route)
            async let mission = readIfAvailable("mission") { try await client.mission(over: route) }
            async let profile = readIfAvailable("detail") { try await client.profile(of: route) }
            let detail = try await ObjectiveDetail(
                objective: response.objective,
                mission: mission,
                profile: profile,
                now: now(),
                timeZone: .current
            )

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

    /// Shows the spinner again after a failed first load. It reads nothing itself: the screen's load task does,
    /// so that leaving the screen cancels the reads.
    func retry() {
        state = .loading
        retries += 1
    }

    /// Asks the mission to stop, shows the request as soon as Mission Control takes it, then reads the mission
    /// again. Reads already under way predate the request, so what they bring is dropped. A refusal because the
    /// mission is complete also reads it again, so the stop is no longer offered.
    func requestMissionStop() async throws {
        let requestedAt: Date
        do {
            requestedAt = try await client.stopMission(over: route)
        } catch let error as DashClientError where error.code == "MISSION_COMPLETE" {
            await reloadMission()
            throw error
        }

        startedLoads += 1
        apply(changingDetail { $0.recordStopRequest(at: requestedAt) }, from: startedLoads)

        await reloadMission()
    }

    /// A read that fails leaves the mission on screen as it is.
    private func reloadMission() async {
        startedLoads += 1
        let load = startedLoads

        do {
            let mission = try await client.mission(over: route)
            apply(changingDetail { $0.replaceMission(with: mission) }, from: load)
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Reloading a mission failed: \(String(describing: error), privacy: .private)")
        }
    }

    private func changingDetail(_ change: (inout ObjectiveDetail) -> Void) -> ObjectiveDetailState {
        guard case .loaded(var detail, let isStale) = state else { return state }
        change(&detail)
        return .loaded(detail, isStale: isStale)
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

    private func readIfAvailable<Value>(_ name: String, read: () async throws -> Value?) async throws -> Value? {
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
