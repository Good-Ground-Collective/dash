import Synchronization
import Testing

@testable import Dash

/// The tests submit with `Task.immediate` from the main actor, which runs the caller up to its first
/// suspension. By then `run` has taken its place in the queue and is listening for cancellation.
nonisolated struct RegistrationQueueTests {
    private enum Event: Equatable {
        case started(Int, cancelled: Bool)
        case finished(Int)
    }

    @MainActor
    @Test(.timeLimit(.minutes(1))) func runsOneAtATimeInTheOrderAsked() async {
        let queue = RegistrationQueue()
        let gate = StubGate()
        let events = Mutex<[Event]>([])

        let first = Task.immediate {
            await queue.run {
                events.withLock { $0.append(.started(1, cancelled: Task.isCancelled)) }
                await gate.holdUntilOpened()
                events.withLock { $0.append(.finished(1)) }
            }
        }
        await gate.waitUntilHeld()
        let second = Task.immediate {
            await queue.run {
                events.withLock { $0.append(.started(2, cancelled: Task.isCancelled)) }
            }
        }
        #expect(events.withLock { $0 } == [.started(1, cancelled: false)])
        gate.open()
        await first.value
        await second.value

        #expect(
            events.withLock { $0 } == [
                .started(1, cancelled: false), .finished(1), .started(2, cancelled: false),
            ]
        )
    }

    @MainActor
    @Test(.timeLimit(.minutes(1))) func stillRunsACancelledRegistrationInItsTurn() async {
        let queue = RegistrationQueue()
        let gate = StubGate()
        let events = Mutex<[Event]>([])

        let first = Task.immediate {
            await queue.run {
                events.withLock { $0.append(.started(1, cancelled: Task.isCancelled)) }
                await gate.holdUntilOpened()
                events.withLock { $0.append(.finished(1)) }
            }
        }
        await gate.waitUntilHeld()
        let second = Task.immediate {
            await queue.run {
                events.withLock { $0.append(.started(2, cancelled: Task.isCancelled)) }
                events.withLock { $0.append(.finished(2)) }
            }
        }
        let third = Task.immediate {
            await queue.run {
                events.withLock { $0.append(.started(3, cancelled: Task.isCancelled)) }
            }
        }
        second.cancel()
        #expect(events.withLock { $0 } == [.started(1, cancelled: false)])
        gate.open()
        await first.value
        await second.value
        await third.value

        #expect(
            events.withLock { $0 } == [
                .started(1, cancelled: false), .finished(1),
                .started(2, cancelled: true), .finished(2),
                .started(3, cancelled: false),
            ]
        )
    }
}
