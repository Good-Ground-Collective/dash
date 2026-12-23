import Synchronization

/// Keeps one stubbed response back, so that a test decides when it arrives.
nonisolated final class StubGate: Sendable {
    private let release = Mutex<(@Sendable () -> Void)?>(nil)
    private let held = AsyncStream<Void>.makeStream()

    func hold(_ deliver: @escaping @Sendable () -> Void) {
        release.withLock { $0 = deliver }
        held.continuation.yield()
    }

    /// Returns once a request is waiting at the gate.
    func waitUntilHeld() async {
        var arrivals = held.stream.makeAsyncIterator()
        _ = await arrivals.next()
    }

    func open() {
        release.withLock { $0 }?()
    }
}

extension StubGate {
    /// Suspends the caller at the gate until it opens.
    func holdUntilOpened() async {
        await withCheckedContinuation { continuation in
            hold { continuation.resume() }
        }
    }
}
