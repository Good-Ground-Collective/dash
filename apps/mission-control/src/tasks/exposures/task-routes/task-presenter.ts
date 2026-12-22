import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskView,
  ThreadView,
  ThreadSummaryView,
} from '#src/tasks/contracts/task-routes.ts';

/** Tasks and threads as the owner's browser reads them: times as ISO strings, and nothing of the bench's claim. */
export class TaskPresenter {
  static thread(thread: ResearchThread): ThreadView {
    return {
      id: thread.id,
      title: thread.title,
      status: thread.status,
      scopeKind: thread.scopeKind,
      scopeId: thread.scopeId,
      ticketRef: thread.ticketRef,
      repository: thread.repository,
      createdAt: thread.createdAt.toISOString(),
      updatedAt: thread.updatedAt.toISOString(),
      answeredAt: thread.answeredAt?.toISOString() ?? null,
    };
  }

  static threadSummary(props: {
    thread: ResearchThread;
    latestTask: Task | null;
  }): ThreadSummaryView {
    return {
      ...TaskPresenter.thread(props.thread),
      latestTask:
        props.latestTask === null ? null : TaskPresenter.task(props.latestTask),
    };
  }

  static task(task: Task): TaskView {
    return {
      id: task.id,
      threadId: task.threadId,
      parentTaskId: task.parentTaskId,
      origin: task.origin,
      benchId: task.benchId,
      benchName: task.benchName,
      kind: task.kind,
      question: task.question,
      repository: task.repository,
      state: task.state,
      failureReason: task.failureReason,
      failureMessage: task.failureMessage,
      questionId: task.questionId,
      queuedAt: task.queuedAt.toISOString(),
      startedAt: task.startedAt?.toISOString() ?? null,
      endedAt: task.endedAt?.toISOString() ?? null,
      cancelRequestedAt: task.cancelRequestedAt?.toISOString() ?? null,
      resultArtifactId: task.resultArtifactId,
      resultArtifactVersion: task.resultArtifactVersion,
      answer: task.answer,
      costUsd: task.costUsd,
      numTurns: task.numTurns,
    };
  }
}
