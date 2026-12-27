import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatLineStoreSvelte } from '#lib/tasks/chat/chat-line-store.svelte.ts';
import type { TaskStateKind } from '#lib/tasks/task-state-view.ts';

/** What a mission's agent is doing. `step` is `null` while a turn runs with no tool step yet. */
export type MissionActivityState =
  | { kind: 'working'; step: string | null }
  | { kind: 'waiting'; on?: string }
  | { kind: 'paused' };

/** Reads what a mission's agent is doing from its chat. */
export class MissionActivity {
  /**
   * A turn runs while the chat's task is running and the newest line the agent has taken in is not
   * its own reply, or it is still writing one. `null` when the task's state is not known and the
   * mission is not paused. A task that isn't running waits `on` what a queued mission waits for,
   * when `wait` names it.
   */
  static of(props: {
    entries: readonly TranscriptEntry[];
    streaming: string;
    taskState: TaskStateKind | null;
    pausedAt: Date | null;
    wait?: string | null;
  }): MissionActivityState | null {
    if (props.pausedAt !== null) return { kind: 'paused' };
    if (props.taskState === null) return null;
    if (props.taskState !== 'running') {
      return props.wait
        ? { kind: 'waiting', on: props.wait }
        : { kind: 'waiting' };
    }

    const taken = props.entries.filter(
      (entry) => !ChatLineStoreSvelte.isWaiting(entry),
    );
    if (props.streaming === '' && taken.at(-1)?.role === 'agent') {
      return { kind: 'waiting' };
    }
    return { kind: 'working', step: MissionActivity.stepOf(taken) };
  }

  /** The newest tool step since a person last spoke. */
  private static stepOf(taken: readonly TranscriptEntry[]): string | null {
    const latest = taken.findLast(({ role }) => role !== 'agent');
    return latest?.role === 'tool' ? (latest.toolName ?? 'Tool') : null;
  }
}
