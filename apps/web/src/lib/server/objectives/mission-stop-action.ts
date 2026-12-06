import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';

export const missionStopActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type MissionStopActionProps = z.input<
  typeof missionStopActionPropsSchema
>;

export type MissionStopActionEvent = Pick<RequestEvent, 'fetch' | 'params'>;

/** What the Objective page shows after a stop was asked for: a `message` when Mission Control didn't take it. */
export interface MissionStopResult {
  missionStop: { message: string | null };
}

type Reply = MissionStopResult | ActionFailure<MissionStopResult>;

const refusals = new Map<string, string>([
  ['SIGN_IN_REQUIRED', 'Sign in again to ask the mission to stop.'],
  ['MISSION_NOT_FOUND', 'No mission is running over this objective.'],
  ['MISSION_COMPLETE', 'This mission is already complete.'],
]);

/** The Objective page's `?/stopMission` form action: asks Mission Control to queue a stop for the mission over the page's objective, from the web server. */
export interface MissionStopAction {
  readonly stopMission: (event: MissionStopActionEvent) => Promise<Reply>;
}

export class MissionControlMissionStopAction implements MissionStopAction {
  private readonly apiBaseUrl: string;

  constructor(props: MissionStopActionProps) {
    this.apiBaseUrl = missionStopActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly stopMission = async (
    event: MissionStopActionEvent,
  ): Promise<Reply> => {
    const id = event.params['id'];
    if (id === undefined) {
      return fail(400, {
        missionStop: { message: 'That isn’t a mission Dash can stop.' },
      });
    }

    try {
      await new HttpObjectives({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).stopMission({ id });
      return { missionStop: { message: null } };
    } catch (error) {
      return this.refusal({ error });
    }
  };

  private refusal(props: { error: unknown }): Reply {
    const { error } = props;
    const known =
      error instanceof MissionControlError
        ? refusals.get(error.code)
        : undefined;
    if (known === undefined) {
      console.warn(
        `Mission Control did not take the stop request: ${String(error)}`,
      );
    }
    const status = error instanceof MissionControlError ? error.status : 502;
    return fail(status >= 400 && status < 600 ? status : 502, {
      missionStop: {
        message: known ?? 'Mission Control didn’t take that. Try again.',
      },
    });
  }
}
