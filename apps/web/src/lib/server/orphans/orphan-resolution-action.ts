import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectives, type ObjectivesClient } from '#lib/api/objectives.ts';
import {
  OrphanActions,
  type OrphanResult,
} from '#lib/objectives/orphans/orphan-actions.ts';

export const orphanResolutionActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type OrphanResolutionActionProps = z.input<
  typeof orphanResolutionActionPropsSchema
>;

export type OrphanActionEvent = Pick<RequestEvent, 'fetch' | 'request'>;

const refusals = new Map<string, string>([
  ['ORPHAN_NOT_FOUND', 'This was already settled. Reload to see the latest.'],
  [
    'OBJECTIVE_NOT_FOUND',
    'That objective isn’t in your trackers any more. Pick another.',
  ],
  [
    'TARGET_HAS_OVERLAY',
    'That objective already has settings of its own in Dash. Pick another.',
  ],
  ['SIGN_IN_REQUIRED', 'Sign in again to change this.'],
]);

/** Home's `?/orphan` form action: deletes, keeps or moves the settings of an objective that left the person's trackers, through Mission Control, from the web server. */
export interface OrphanResolutionAction {
  readonly resolve: (
    event: OrphanActionEvent,
  ) => Promise<OrphanResult | ActionFailure<OrphanResult>>;
}

export class MissionControlOrphanResolutionAction implements OrphanResolutionAction {
  private readonly apiBaseUrl: string;

  constructor(props: OrphanResolutionActionProps) {
    this.apiBaseUrl = orphanResolutionActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly resolve = async (
    event: OrphanActionEvent,
  ): Promise<OrphanResult | ActionFailure<OrphanResult>> => {
    const form = OrphanActions.parseForm(await event.request.formData());
    if (form === null) {
      return fail(400, {
        orphan: {
          id: null,
          action: null,
          message: 'That isn’t a choice Dash can make.',
          droppedFields: [],
        },
      });
    }

    try {
      const { droppedFields } = await this.client(event).resolveOrphan(form);
      return {
        orphan: {
          id: form.nodeId,
          action: form.resolution.action,
          message: null,
          droppedFields,
        },
      };
    } catch (error) {
      const known =
        error instanceof MissionControlError
          ? refusals.get(error.code)
          : undefined;
      if (known === undefined) {
        console.warn(
          `Mission Control did not resolve an orphan: ${String(error)}`,
        );
      }
      const status = error instanceof MissionControlError ? error.status : 502;
      return fail(status >= 400 && status < 600 ? status : 502, {
        orphan: {
          id: form.nodeId,
          action: form.resolution.action,
          droppedFields: [],
          message: known ?? 'Mission Control didn’t save that. Try again.',
        },
      });
    }
  };

  private client(event: OrphanActionEvent): ObjectivesClient {
    return new HttpObjectives({ baseUrl: this.apiBaseUrl, fetch: event.fetch });
  }
}
