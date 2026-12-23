import Synchronization

/// Runs registrations one at a time, in the order they ask. Each one replaces the whole set of registered
/// categories, so two that overlapped would each drop the other's. An actor would not do, because it lets
/// the next caller in whenever one is suspended.
nonisolated final class RegistrationQueue: Sendable {
    private let awaitLatest = Mutex<(@Sendable () async -> Void)?>(nil)

    /// Returns what `registration` returns, once it has had its turn. Cancelling the caller cancels the
    /// registration, which still waits for the ones ahead of it.
    func run<Outcome: Sendable>(_ registration: @escaping @Sendable () async -> Outcome) async -> Outcome {
        let turn = awaitLatest.withLock { awaitLatest in
            let awaitPrevious = awaitLatest
            let turn = Task {
                await awaitPrevious?()
                return await registration()
            }
            awaitLatest = { _ = await turn.value }
            return turn
        }
        return await withTaskCancellationHandler {
            await turn.value
        } onCancel: {
            turn.cancel()
        }
    }
}
