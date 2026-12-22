/// Waits for the tasks a piece of synchronous work starts. A task copies the task-local values in force
/// where it starts and releases them when it ends, so the last copy of the witness goes with the last task.
nonisolated final class TaskWitness: Sendable {
    @TaskLocal private static var current: TaskWitness?

    private let end: AsyncStream<Never>.Continuation

    private init(end: AsyncStream<Never>.Continuation) {
        self.end = end
    }

    deinit {
        end.finish()
    }

    /// Returns once every `Task` that `work` started has finished, at once when it started none.
    static func waitForTasks(startedBy work: () -> Void) async {
        let (ended, end) = AsyncStream.makeStream(of: Never.self)
        $current.withValue(TaskWitness(end: end), operation: work)
        for await _ in ended {}
    }
}
