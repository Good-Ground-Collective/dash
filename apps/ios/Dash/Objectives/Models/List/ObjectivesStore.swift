import OSLog
import Observation

/// The active objectives as the phone last read them.
@Observable
final class ObjectivesStore {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "objectives")

    /// The last read that succeeded; `nil` until one has.
    private(set) var objectives: Objectives?
    private(set) var hasFailed = false

    private let client: DashClient
    private var startedLoads = 0
    private var appliedLoad = 0

    init(client: DashClient) {
        self.client = client
    }

    /// Reads the objectives again, keeping the last ones if that fails. A slower, older read never replaces a
    /// newer one.
    func refresh() async {
        startedLoads += 1
        let load = startedLoads

        do {
            let fetched = try await client.activeObjectives()
            guard load > appliedLoad else { return }
            appliedLoad = load
            objectives = fetched
            hasFailed = false
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Loading objectives failed: \(String(describing: error), privacy: .private)")
            guard load > appliedLoad else { return }
            appliedLoad = load
            hasFailed = true
        }
    }
}
