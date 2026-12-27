import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { HttpBenchSettings } from '#lib/api/benches/bench-settings.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { BenchSettingsForms } from '#lib/benches/bench-settings-forms.ts';
import { BenchWatchEdits } from '#lib/benches/bench-watch-edits.ts';

export const benchSettingsActionPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type BenchSettingsActionProps = z.input<
  typeof benchSettingsActionPropsSchema
>;

export type BenchSettingsActionEvent = Pick<RequestEvent, 'fetch' | 'request'>;

/** What a form action answers: which bench it was for, and why it didn't go through, or `null`. */
export interface BenchSettingsResult {
  benches: {
    benchId: string | null;
    message: string | null;
    /** Set when the Personal switch was refused, so the refusal shows beside it. */
    setting?: 'personal';
  };
}

type Reply = BenchSettingsResult | ActionFailure<BenchSettingsResult>;

const refusals = new Map<string, string>([
  ['NO_ACTIVE_WORKSPACE', 'No active workspace'],
  ['SIGN_IN_REQUIRED', 'Sign in again to change this.'],
  ['BENCH_NOT_FOUND', 'That bench is gone. Reload to see the latest.'],
  [
    'BENCH_PAIRER_ONLY',
    'Only the person who paired this bench can change that.',
  ],
  ['BENCH_HAS_OTHERS_WORK', 'Others still have unfinished work here'],
  [
    'FST_ERR_VALIDATION',
    'Dash can’t save that. Use process names up to 256 characters and an interval from 1 to 3600 seconds.',
  ],
]);

/** The `?/change` and `?/personal` form actions of a bench’s settings: what it watches, and whether it is Personal, saved through Mission Control from the web server. */
export interface BenchSettingsAction {
  readonly change: (event: BenchSettingsActionEvent) => Promise<Reply>;
  readonly personal: (event: BenchSettingsActionEvent) => Promise<Reply>;
}

export class MissionControlBenchSettingsAction implements BenchSettingsAction {
  private readonly apiBaseUrl: string;

  constructor(props: BenchSettingsActionProps) {
    this.apiBaseUrl = benchSettingsActionPropsSchema.parse(props).apiBaseUrl;
  }

  readonly change = async (event: BenchSettingsActionEvent): Promise<Reply> => {
    const form = BenchSettingsForms.change(await event.request.formData());
    if (form === null) {
      return this.unreadableForm();
    }

    const client = this.client(event);
    try {
      const current = (await client.list()).find(
        (bench) => bench.benchId === form.benchId,
      );
      if (current === undefined) {
        throw new MissionControlError({
          path: 'api/benches/settings',
          status: 404,
          code: 'BENCH_NOT_FOUND',
        });
      }
      await client.change({
        benchId: form.benchId,
        overrides: BenchWatchEdits.apply({
          overrides: current.overrides,
          defaults: current.defaults.watchList,
          edit: form.edit,
        }),
      });
      return { benches: { benchId: form.benchId, message: null } };
    } catch (error) {
      return this.refusal({ error, benchId: form.benchId });
    }
  };

  readonly personal = async (
    event: BenchSettingsActionEvent,
  ): Promise<Reply> => {
    const form = BenchSettingsForms.personal(await event.request.formData());
    if (form === null) {
      return this.unreadableForm();
    }

    try {
      await this.client(event).setPersonal(form);
      return { benches: { benchId: form.benchId, message: null } };
    } catch (error) {
      return this.refusal({
        error,
        benchId: form.benchId,
        setting: 'personal',
      });
    }
  };

  private client(event: BenchSettingsActionEvent): HttpBenchSettings {
    return new HttpBenchSettings({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }

  private unreadableForm(): Reply {
    return fail(400, {
      benches: {
        benchId: null,
        message: 'That isn’t a change Dash can save.',
      },
    });
  }

  private refusal(props: {
    error: unknown;
    benchId: string;
    setting?: 'personal';
  }): Reply {
    const known =
      props.error instanceof MissionControlError
        ? refusals.get(props.error.code)
        : undefined;
    if (known === undefined) {
      console.warn(
        `Mission Control did not save the bench settings: ${String(props.error)}`,
      );
    }
    const status =
      props.error instanceof MissionControlError ? props.error.status : 502;
    const benches: BenchSettingsResult['benches'] = {
      benchId: props.benchId,
      message: known ?? 'Mission Control didn’t save that. Try again.',
    };
    if (props.setting !== undefined) {
      benches.setting = props.setting;
    }

    return fail(status >= 400 && status < 600 ? status : 502, { benches });
  }
}
