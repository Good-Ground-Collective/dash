import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import { ObjectiveSyncCooldownError } from '#lib/api/objective-sync/objective-sync-cooldown-error.ts';
import { ObjectiveSyncWording } from '#lib/objectives/sync/objective-sync-wording.ts';
import type { ObjectiveSyncAnswer } from '#lib/objectives/sync/objective-sync-button-state.ts';

export const objectiveSyncActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectiveSyncActionProps = z.input<
  typeof objectiveSyncActionPropsSchema
>;

export type ObjectiveSyncActionEvent = Pick<RequestEvent, 'fetch' | 'params'>;

/** What the Objective page shows after Sync now was asked for. */
export interface ObjectiveSyncResult {
  objectiveSync: ObjectiveSyncAnswer;
}

type Reply = ObjectiveSyncResult | ActionFailure<ObjectiveSyncResult>;

const refusals = new Map<string, string>([
  ['SIGN_IN_REQUIRED', 'Sign in again to sync.'],
  ['OBJECTIVE_NOT_FOUND', 'This objective is no longer in your trackers.'],
]);

/** The Objective page's `?/syncNow` form action: asks Mission Control to read the tracker now. */
export interface ObjectiveSyncAction {
  readonly syncNow: (event: ObjectiveSyncActionEvent) => Promise<Reply>;
}

export class MissionControlObjectiveSyncAction implements ObjectiveSyncAction {
  private readonly apiBaseUrl: string;

  constructor(props: ObjectiveSyncActionProps) {
    this.apiBaseUrl = objectiveSyncActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly syncNow = async (
    event: ObjectiveSyncActionEvent,
  ): Promise<Reply> => {
    const id = event.params['id'];
    if (id === undefined) {
      return fail(400, {
        objectiveSync: {
          message: 'That isn’t an objective Dash can sync.',
          retryAfterSeconds: null,
        },
      });
    }

    try {
      await new HttpObjectiveSync({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).syncNow({ id });
      return { objectiveSync: { message: null, retryAfterSeconds: null } };
    } catch (error) {
      return this.refusal({ error });
    }
  };

  private refusal(props: { error: unknown }): Reply {
    const { error } = props;
    if (error instanceof ObjectiveSyncCooldownError) {
      const { retryAfterSeconds } = error;
      return fail(429, {
        objectiveSync: {
          message: ObjectiveSyncWording.tryAgain(retryAfterSeconds),
          retryAfterSeconds,
        },
      });
    }

    const known =
      error instanceof MissionControlError
        ? refusals.get(error.code)
        : undefined;
    if (known === undefined) {
      console.warn(`Mission Control did not take Sync now: ${String(error)}`);
    }
    const status = error instanceof MissionControlError ? error.status : 502;
    return fail(status >= 400 && status < 600 ? status : 502, {
      objectiveSync: {
        message: known ?? ObjectiveSyncWording.REFUSED,
        retryAfterSeconds: null,
      },
    });
  }
}
