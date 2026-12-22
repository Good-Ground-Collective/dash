import Synchronization

/// Collects the error codes that sign-in reports.
nonisolated final class CodeLog: Sendable {
    private let stored = Mutex<[String]>([])

    var codes: [String] { stored.withLock { $0 } }

    func append(_ code: String) {
        stored.withLock { $0.append(code) }
    }
}
