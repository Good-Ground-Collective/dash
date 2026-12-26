import { z } from 'zod';
import { HttpBenchSettings } from '#lib/api/benches/bench-settings.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { BenchSettingsState } from '#lib/benches/bench-settings-view.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';

export const benchSettingsLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type BenchSettingsLoaderProps = z.input<
  typeof benchSettingsLoaderPropsSchema
>;

/** Reads the person's benches and what each watches for Settings → Benches. A failed read never fails the page. */
export interface BenchSettingsLoader {
  readonly read: (event: AuthPageLoadEvent) => Promise<BenchSettingsState>;
}

export class MissionControlBenchSettingsLoader implements BenchSettingsLoader {
  private readonly apiBaseUrl: string;

  constructor(props: BenchSettingsLoaderProps) {
    this.apiBaseUrl = benchSettingsLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (
    event: AuthPageLoadEvent,
  ): Promise<BenchSettingsState> => {
    try {
      const benches = await new HttpBenchSettings({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).list();
      return { status: 'loaded', benches };
    } catch (error) {
      if (
        error instanceof MissionControlError &&
        error.code === 'NO_ACTIVE_WORKSPACE'
      ) {
        return { status: 'no-active-workspace' };
      }
      console.warn(
        `Mission Control did not send the bench settings: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  };
}
