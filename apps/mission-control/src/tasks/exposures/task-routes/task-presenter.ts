import type { ChatModels } from '#src/tasks/contracts/session-options/session-options.ts';
import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type {
  ChatTaskView,
  TranscriptEntryView,
} from '#src/tasks/contracts/task-chat-routes.ts';
import type { TranscriptEntry } from '#src/tasks/contracts/task-transcript.ts';
import type { TaskViewFacts } from '#src/tasks/services/task-view-facts-lookup/task-view-facts.ts';
import type {
  TaskOpenQuestion,
  TaskQuestion,
} from '#src/tasks/chat/services/task-questions/task-questions.ts';
import type {
  TaskView,
  ThreadView,
  ThreadSummaryView,
} from '#src/tasks/contracts/task-routes.ts';

/** Tasks and threads as a member's browser reads them: times as ISO strings, and nothing of the bench's claim. */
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
    facts: TaskViewFacts;
  }): ThreadSummaryView {
    return {
      ...TaskPresenter.thread(props.thread),
      latestTask:
        props.latestTask === null
          ? null
          : TaskPresenter.task(props.latestTask, props.facts),
    };
  }

  static task(task: Task, facts: TaskViewFacts): TaskView {
    return {
      id: task.id,
      threadId: task.threadId,
      parentTaskId: task.parentTaskId,
      origin: task.origin,
      benchId: task.benchId,
      benchName: task.benchName,
      agentId: task.agentId,
      agentName:
        task.agentId === null
          ? null
          : (facts.agentNames.get(task.agentId) ?? null),
      waitingForBench: facts.waitingForBench.has(task.id),
      waitingFor: facts.waitingForClaudeToken.has(task.id)
        ? 'claude_token'
        : null,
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
      pauseRequestedAt: task.pauseRequestedAt?.toISOString() ?? null,
      pausedAt: task.pausedAt?.toISOString() ?? null,
      stopRequestedAt: task.stopRequestedAt?.toISOString() ?? null,
      resultArtifactId: task.resultArtifactId,
      resultArtifactVersion: task.resultArtifactVersion,
      answer: task.answer,
      costUsd: task.costUsd,
      numTurns: task.numTurns,
      missionObjectiveId: task.mission?.objectiveId ?? null,
      network: task.network,
    };
  }

  static chatTask(
    props: ChatModels & {
      task: Task;
      openQuestions: TaskOpenQuestion[];
      questions: TaskQuestion[];
      imagesAvailable: boolean;
      chatSettingsSupported: boolean;
      facts: TaskViewFacts;
    },
  ): ChatTaskView {
    return {
      ...TaskPresenter.task(props.task, props.facts),
      interruptRequestedAt:
        props.task.interruptRequestedAt?.toISOString() ?? null,
      imagesAvailable: props.imagesAvailable,
      model: props.task.model,
      effort: props.task.effort,
      models: props.models,
      currentModel: props.currentModel,
      chatSettingsSupported: props.chatSettingsSupported,
      openQuestions: props.openQuestions,
      questions: props.questions.map((question) => ({
        ...question,
        askedAt: question.askedAt.toISOString(),
        closedAt: question.closedAt?.toISOString() ?? null,
      })),
    };
  }

  static transcriptEntry(entry: TranscriptEntry): TranscriptEntryView {
    return {
      id: entry.id,
      seq: entry.seq,
      role: entry.role,
      text: entry.text,
      toolName: entry.toolName,
      imageIds: entry.imageIds,
      createdAt: entry.createdAt.toISOString(),
      author: entry.author,
      sendNow: entry.sendNow,
      servedAt: entry.servedAt?.toISOString() ?? null,
      ackedAt: entry.ackedAt?.toISOString() ?? null,
      deliveredAt: entry.ackedAt?.toISOString() ?? null,
    };
  }
}
