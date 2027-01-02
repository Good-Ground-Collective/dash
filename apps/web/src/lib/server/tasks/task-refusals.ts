import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { RepositoryRefusals } from '#lib/server/tasks/refusals/repository-refusals.ts';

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
  [
    'AGENT_PROFILE_NOT_FOUND',
    'That agent isn’t in this workspace or was archived.',
  ],
  ['BENCH_NOT_ASSIGNED', 'That bench isn’t assigned to this agent.'],
  ['AGENT_GITHUB_APP_NOT_CONNECTED', RepositoryRefusals.NO_IDENTITY],
  ['AGENT_GITHUB_APP_REFUSED', RepositoryRefusals.IDENTITY_REFUSED],
  ['GITHUB_UNREACHABLE', RepositoryRefusals.GITHUB_SILENT],
  ['OBJECTIVE_HAS_NO_MISSION_SCOPE', 'This objective can’t be prepared.'],
  ['PREPARATION_NEEDS_GITHUB', 'Only GitHub work can be prepared in chat.'],
  ['PREPARATION_REPOSITORY_REQUIRED', RepositoryRefusals.REQUIRED],
  ['PREPARATION_REPOSITORY_UNAVAILABLE', RepositoryRefusals.UNAVAILABLE],
  ['PREPARATION_REPOSITORY_NOT_COVERED', RepositoryRefusals.NOT_COVERED],
]);

export interface TaskRefusal {
  status: number;
  message: string;
}

/** How a refusal from Mission Control reads on the Tasks pages and for a preparation chat. */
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
