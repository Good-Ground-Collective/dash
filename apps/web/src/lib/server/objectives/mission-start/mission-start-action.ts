import {
  type ActionFailure,
  fail,
  redirect,
  type RequestEvent,
} from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import { MissionAlreadyRunningError } from '#lib/api/objective-missions/mission-already-running-error.ts';
import {
  baseBranchSchema,
  missionStartRequestSchema,
  ticketsInFlightSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import {
  chosenIdSchema,
  chosenRepositorySchema,
  networkChoiceSchema,
} from '#lib/server/objectives/mission-start/mission-form-fields.ts';
import { RepositoryRefusals } from '#lib/server/tasks/refusals/repository-refusals.ts';

export const missionStartActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type MissionStartActionProps = z.input<
  typeof missionStartActionPropsSchema
>;

export type MissionStartActionEvent = Pick<
  RequestEvent,
  'fetch' | 'params' | 'request'
>;

/** Why the mission did not start. A start that goes through redirects to its chat instead. */
export interface MissionStartResult {
  missionStart: { message: string };
}

type Reply = ActionFailure<MissionStartResult>;

const refusals = new Map<string, string>([
  ['SIGN_IN_REQUIRED', 'Sign in again to start a mission.'],
  ['OBJECTIVE_NOT_FOUND', 'That objective isn’t in your trackers.'],
  [
    'AGENT_PROFILE_NOT_FOUND',
    'That agent isn’t in this workspace or was archived.',
  ],
  ['TASK_NO_BENCH', 'Choose a bench.'],
  ['TASK_BENCH_NOT_PAIRED', 'That bench isn’t paired to run tasks.'],
  [
    'TASK_BENCH_PERSONAL',
    'That bench is Personal to the person who paired it.',
  ],
  ['BENCH_NOT_ASSIGNED', 'That bench isn’t assigned to this agent.'],
  ['TASK_BENCH_CANNOT_CHAT', 'That bench can’t run chats yet.'],
  ['CLAUDE_TOKEN_NOT_LENT', 'That Claude token isn’t lent to this agent.'],
  ['MISSION_TOO_LARGE', 'That bench hasn’t the slots for this many tickets.'],
  ['OBJECTIVE_HAS_NO_MISSION_SCOPE', 'This objective can’t run as a mission.'],
  ['MISSION_REPOSITORY_REQUIRED', RepositoryRefusals.REQUIRED],
  ['MISSION_REPOSITORY_UNAVAILABLE', RepositoryRefusals.UNAVAILABLE],
  ['MISSION_REPOSITORY_NOT_COVERED', RepositoryRefusals.NOT_COVERED],
  ['MISSION_BASE_BRANCH_REQUIRED', 'Choose a base branch.'],
  ['AGENT_GITHUB_APP_NOT_CONNECTED', RepositoryRefusals.NO_IDENTITY],
  ['AGENT_GITHUB_APP_REFUSED', RepositoryRefusals.IDENTITY_REFUSED],
  ['GITHUB_UNREACHABLE', RepositoryRefusals.GITHUB_SILENT],
  ['TASK_HOST_NEEDS_MAC', 'This mission needs a Mac bench.'],
  [
    'TASK_HOST_NOT_CONFIRMED',
    'This mission runs on the Mac itself and needs your confirmation.',
  ],
]);

const unusable = 'Check the run settings and try again.';

/** Only the exact word confirms a run on the host; anything else is left out of the start. */
const hostConfirmationSchema = z.preprocess(
  (value) => (value === 'true' ? true : undefined),
  z.boolean().optional(),
);

const missionStartFormSchema = missionStartRequestSchema.extend({
  benchId: chosenIdSchema,
  claudeTokenId: chosenIdSchema,
  baseBranch: z.string().trim().pipe(baseBranchSchema),
  ticketsInFlight: z.coerce.number().pipe(ticketsInFlightSchema),
  hostConfirmed: hostConfirmationSchema,
  network: networkChoiceSchema,
  repository: chosenRepositorySchema,
});

/** The Objective page's `?/startMission` form action: starts a mission and opens its chat. */
export interface MissionStartAction {
  readonly startMission: (event: MissionStartActionEvent) => Promise<Reply>;
}

export class MissionControlMissionStartAction implements MissionStartAction {
  private readonly apiBaseUrl: string;

  constructor(props: MissionStartActionProps) {
    this.apiBaseUrl = missionStartActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly startMission = async (
    event: MissionStartActionEvent,
  ): Promise<Reply> => {
    const id = event.params['id'];
    const form = await event.request.formData();
    const parsed = missionStartFormSchema.safeParse({
      agentId: form.get('agentId') ?? '',
      benchId: form.get('benchId') ?? '',
      claudeTokenId: form.get('claudeTokenId') ?? '',
      trustedLogins: form.getAll('trustedLogins'),
      baseBranch: form.get('baseBranch') ?? '',
      ticketsInFlight: form.get('ticketsInFlight') ?? '',
      hostConfirmed: form.get('hostConfirmed'),
      network: form.get('network'),
      repository: form.get('repository'),
    });
    if (id === undefined || !parsed.success) {
      return fail(400, { missionStart: { message: unusable } });
    }

    let threadId: string;
    try {
      const starts = new HttpObjectiveMissionStarts({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      });
      ({ threadId } = await starts.startMission({ id, request: parsed.data }));
    } catch (error) {
      if (!(error instanceof MissionAlreadyRunningError)) {
        return this.refusal({ error });
      }
      threadId = error.threadId;
    }
    redirect(303, `/tasks/${encodeURIComponent(threadId)}`);
  };

  private refusal(props: { error: unknown }): Reply {
    const { error } = props;
    const known =
      error instanceof MissionControlError
        ? refusals.get(error.code)
        : undefined;
    if (known === undefined) {
      console.warn(
        `Mission Control did not start the mission: ${String(error)}`,
      );
    }
    const status = error instanceof MissionControlError ? error.status : 502;
    return fail(status >= 400 && status < 600 ? status : 502, {
      missionStart: {
        message: known ?? 'Mission Control didn’t take that. Try again.',
      },
    });
  }
}
