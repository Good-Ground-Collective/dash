import Synchronization

/// Counts calls made from a stub server's request handler.
nonisolated final class Counter: Sendable {
    private let value = Mutex(0)

    var count: Int {
        value.withLock { $0 }
    }

    func increment() -> Int {
        value.withLock {
            $0 += 1
            return $0
        }
    }
}
