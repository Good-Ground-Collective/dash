import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { HttpHarnessUpdates } from '#lib/api/benches/harness-updates.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import {
  type BenchHarnessUpdateForm,
  BenchHarnessUpdateForms,
} from '#lib/benches/harnesses/bench-harness-update-forms.ts';

export const benchHarnessUpdateActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type BenchHarnessUpdateActionProps = z.input<
  typeof benchHarnessUpdateActionPropsSchema
>;

export type BenchHarnessUpdateActionEvent = Pick<
  RequestEvent,
  'fetch' | 'request'
>;

/** What the Benches pages show after an update was asked for: a `message` when Mission Control didn't take it. */
export interface BenchHarnessUpdateResult {
  harnessUpdate: {
    benchId: string | null;
    harnessId: string | null;
    message: string | null;
  };
}

type Reply = BenchHarnessUpdateResult | ActionFailure<BenchHarnessUpdateResult>;

const refusals = new Map<string, string>([
  ['NO_ACTIVE_WORKSPACE', 'No active workspace'],
  ['SIGN_IN_REQUIRED', 'Sign in again to update this.'],
  ['BENCH_NOT_FOUND', 'That bench is gone. Reload to see the latest.'],
  [
    'BENCH_HARNESS_UPDATE_NOT_GRANTED',
    'This bench wasn’t paired with permission to update harnesses. Pair it again and approve updates.',
  ],
  [
    'BENCH_HARNESS_NOT_UPDATABLE',
    'Dash can’t update that harness on this bench.',
  ],
]);

/** The Benches pages’ `?/update` form action: asks one bench to update one harness through Mission Control, from the web server. Pressing it needs no fresh sign-in, because approving updates when the bench was paired is the permission. */
export interface BenchHarnessUpdateAction {
  readonly update: (event: BenchHarnessUpdateActionEvent) => Promise<Reply>;
}

export class MissionControlBenchHarnessUpdateAction implements BenchHarnessUpdateAction {
  private readonly apiBaseUrl: string;

  constructor(props: BenchHarnessUpdateActionProps) {
    this.apiBaseUrl =
      benchHarnessUpdateActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly update = async (
    event: BenchHarnessUpdateActionEvent,
  ): Promise<Reply> => {
    const form = BenchHarnessUpdateForms.update(await event.request.formData());
    if (form === null) {
      return fail(400, {
        harnessUpdate: {
          benchId: null,
          harnessId: null,
          message: 'That isn’t an update Dash can ask for.',
        },
      });
    }

    try {
      await new HttpHarnessUpdates({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).request(form);
      return {
        harnessUpdate: {
          benchId: form.benchId,
          harnessId: form.harnessId,
          message: null,
        },
      };
    } catch (error) {
      return this.refusal({ error, form });
    }
  };

  private refusal(props: {
    error: unknown;
    form: BenchHarnessUpdateForm;
  }): Reply {
    const known =
      props.error instanceof MissionControlError
        ? refusals.get(props.error.code)
        : undefined;
    if (known === undefined) {
      console.warn(
        `Mission Control did not take the harness update: ${String(props.error)}`,
      );
    }
    const status =
      props.error instanceof MissionControlError ? props.error.status : 502;
    return fail(status >= 400 && status < 600 ? status : 502, {
      harnessUpdate: {
        benchId: props.form.benchId,
        harnessId: props.form.harnessId,
        message: known ?? 'Mission Control didn’t take that. Try again.',
      },
    });
  }
}
