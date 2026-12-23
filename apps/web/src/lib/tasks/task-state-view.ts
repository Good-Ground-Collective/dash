import type { ResearchTask } from '#lib/api/tasks/task-contracts.ts';
import { TaskWording } from '#lib/tasks/task-wording.ts';

export type TaskStateKind =
  | 'queued'
  | 'waiting-for-bench'
  | 'running'
  | 'waiting-on-you'
  | 'resumable'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface TaskStateLink {
  text: string;
  href: string;
}

/** What a task's row says about its state: the label, where it leads, and the buttons that apply. */
export interface TaskStateSummary {
  kind: TaskStateKind;
  label: string;
  /** Where “Waiting on you” or a finished answer leads, or `null` when the state has nowhere to go. */
  link: TaskStateLink | null;
  /** A line under the label, such as “Answer being prepared”. */
  note: string | null;
  canCancel: boolean;
  canRetry: boolean;
  /** Whether the agent of a chat is working, so its turn can be halted while the chat stays open. */
  canInterrupt: boolean;
}

/** Reads a task and whether its bench is online as the state the owner sees. A queued task waits for its bench when the bench is offline or cannot run it. */
export class TaskStateView {
  static of(props: {
    task: ResearchTask;
    benchOnline: boolean;
  }): TaskStateSummary {
    const { task } = props;
    if (task.kind === 'chat') return TaskStateView.chat(props);
    if (task.state === 'queued') return TaskStateView.queued(props);
    if (task.state === 'running') {
      return TaskStateView.active({ kind: 'running', label: 'Running', task });
    }
    if (task.state === 'waiting_on_you') return TaskStateView.waiting(task);
    if (task.state === 'done') return TaskStateView.done(task);
    if (task.state === 'failed') return TaskStateView.failed(task);
    return TaskStateView.ended({ kind: 'cancelled', label: 'Cancelled' });
  }

  private static queued(props: {
    task: ResearchTask;
    benchOnline: boolean;
  }): TaskStateSummary {
    const waiting = !props.benchOnline || props.task.waitingForBench;
    return {
      kind: waiting ? 'waiting-for-bench' : 'queued',
      label: waiting
        ? TaskWording.waitingForBench(props.task.benchName)
        : 'Queued',
      link: null,
      note: null,
      canCancel: true,
      canRetry: false,
      canInterrupt: false,
    };
  }

  private static waiting(task: ResearchTask): TaskStateSummary {
    const view = TaskStateView.active({
      kind: 'waiting-on-you',
      label: 'Waiting on you',
      task,
    });
    if (task.questionId === null) return view;
    return {
      ...view,
      link: {
        text: 'Answer the question',
        href: `/questions/${encodeURIComponent(task.questionId)}`,
      },
    };
  }

  private static active(props: {
    kind: TaskStateKind;
    label: string;
    task: ResearchTask;
  }): TaskStateSummary {
    const cancelling = props.task.cancelRequestedAt !== null;
    return {
      kind: props.kind,
      label: props.label,
      link: null,
      note: cancelling ? 'Cancelling' : null,
      canCancel: !cancelling,
      canRetry: false,
      canInterrupt: false,
    };
  }

  private static done(task: ResearchTask): TaskStateSummary {
    const artifactId = task.resultArtifactId;
    return {
      kind: 'done',
      label: 'Done',
      link:
        artifactId === null
          ? null
          : {
              text: 'Open the answer',
              href: `/artifacts/${encodeURIComponent(artifactId)}`,
            },
      note: artifactId === null ? 'Answer being prepared' : null,
      canCancel: false,
      canRetry: false,
      canInterrupt: false,
    };
  }

  private static failed(task: ResearchTask): TaskStateSummary {
    return TaskStateView.ended({
      kind: 'failed',
      label: TaskWording.failedLabel(task.failureReason),
    });
  }

  private static ended(props: {
    kind: TaskStateKind;
    label: string;
  }): TaskStateSummary {
    return {
      kind: props.kind,
      label: props.label,
      link: null,
      note: null,
      canCancel: false,
      canRetry: true,
      canInterrupt: false,
    };
  }

  /** A chat is never retried or "done" with an answer: it is working, waiting on the owner, paused until they write, or ended. */
  private static chat(props: {
    task: ResearchTask;
    benchOnline: boolean;
  }): TaskStateSummary {
    const { task } = props;
    if (task.state === 'queued') return TaskStateView.queued(props);
    if (task.state === 'resumable') return TaskStateView.paused();
    if (task.state === 'running') {
      return TaskStateView.chatActive({
        kind: 'running',
        label: 'Working',
        task,
      });
    }
    if (task.state === 'waiting_on_you') {
      return TaskStateView.chatActive({
        kind: 'waiting-on-you',
        label: 'Waiting on you',
        task,
      });
    }
    if (task.state === 'failed') {
      return { ...TaskStateView.failed(task), canRetry: false };
    }
    return {
      ...TaskStateView.ended({
        kind: task.state === 'done' ? 'done' : 'cancelled',
        label: task.state === 'done' ? 'Ended' : 'Cancelled',
      }),
      canRetry: false,
    };
  }

  private static chatActive(props: {
    kind: TaskStateKind;
    label: string;
    task: ResearchTask;
  }): TaskStateSummary {
    const view = TaskStateView.active(props);
    return {
      ...view,
      canInterrupt: props.kind === 'running' && view.canCancel,
    };
  }

  private static paused(): TaskStateSummary {
    return {
      kind: 'resumable',
      label: 'Paused',
      link: null,
      note: 'Send a message to pick up',
      canCancel: true,
      canRetry: false,
      canInterrupt: false,
    };
  }
}
