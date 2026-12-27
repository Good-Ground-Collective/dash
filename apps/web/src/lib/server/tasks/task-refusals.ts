import { MissionControlError } from '#lib/api/mission-control-error.ts';

const refusals = new Map<string, string>([
  ['SIGN_IN_REQUIRED', 'Sign in again to ask or change a task.'],
  ['TASK_NO_BENCH', 'Choose a bench to run it on.'],
  ['TASK_BENCH_NOT_PAIRED', 'Pair again to allow tasks'],
  [
    'TASK_BENCH_PERSONAL',
    'That bench is Personal to the person who paired it.',
  ],
  ['BENCH_NOT_FOUND', 'That bench is gone. Reload to see the latest.'],
  [
    'TASK_STARTER_LEFT',
    'The person who started this is no longer in the workspace, so it can’t run.',
  ],
  ['TASK_NOT_FOUND', 'That task is gone. Reload to see the latest.'],
  [
    'OBJECTIVE_NOT_FOUND',
    'That objective isn’t in your trackers. Reload to see the latest.',
  ],
  ['THREAD_NOT_FOUND', 'That thread is gone. Reload to see the latest.'],
  [
    'TASK_ALREADY_ENDED',
    'That task has already ended. Reload to see where it is.',
  ],
  ['TASK_ENDED', 'That mission has already ended.'],
  ['NOT_A_MISSION', 'That task is not a mission.'],
  [
    'TASK_BENCH_CANNOT_CHAT',
    'That bench doesn’t run chats yet. Pick another, or ask a research question.',
  ],
  ['TASK_NOT_CHAT', 'That task is not a chat, so it can’t be interrupted.'],
  [
    'TASK_NOT_RETRYABLE',
    'Only a failed or cancelled task can be retried. Reload to see where it is.',
  ],
]);

export interface TaskRefusal {
  status: number;
  message: string;
}

/** How a refusal from Mission Control reads on the Tasks pages. */
export class TaskRefusals {
  /** The status to answer with and the sentence for the person; an unknown refusal is logged and worded generally. */
  static of(props: { error: unknown; didNot: string }): TaskRefusal {
    const { error } = props;
    const known =
      error instanceof MissionControlError
        ? refusals.get(error.code)
        : undefined;
    if (known === undefined) {
      console.warn(`Mission Control did not ${props.didNot}: ${String(error)}`);
    }
    const status = error instanceof MissionControlError ? error.status : 502;
    return {
      status: status >= 400 && status < 600 ? status : 502,
      message: known ?? `Mission Control didn’t ${props.didNot}. Try again.`,
    };
  }
}
