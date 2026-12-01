import { z } from 'zod';
import { HttpBenchSettings } from '#lib/api/benches/bench-settings.ts';
import type { BenchHarnessMatrix } from '#lib/api/benches/harness-updates-contracts.ts';
import { HttpHarnessUpdates } from '#lib/api/benches/harness-updates.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type { BenchSettingsState } from '#lib/benches/bench-settings-view.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';

export const benchSettingsLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type BenchSettingsLoaderProps = z.input<
  typeof benchSettingsLoaderPropsSchema
>;

/** Reads the person's benches, what each watches and which harnesses each has for Settings → Benches. A failed read never fails the page. */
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
      return {
        status: 'loaded',
        benches,
        harnessUpdates: await this.harnessUpdates({ event, benches }),
      };
    } catch (error) {
      console.warn(
        `Mission Control did not send the bench settings: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  };

  private async harnessUpdates(props: {
    event: AuthPageLoadEvent;
    benches: { benchId: string }[];
  }): Promise<Record<string, BenchHarnessMatrix>> {
    const client = new HttpHarnessUpdates({
      baseUrl: this.apiBaseUrl,
      fetch: props.event.fetch,
    });
    const matrices = await Promise.allSettled(
      props.benches.map(({ benchId }) => client.matrix({ benchId })),
    );

    const found: Record<string, BenchHarnessMatrix> = {};
    for (const [index, matrix] of matrices.entries()) {
      const benchId = props.benches[index]?.benchId ?? '';
      if (matrix.status === 'fulfilled') {
        found[benchId] = matrix.value;
      } else {
        console.warn(
          `Mission Control did not send the harnesses of bench ${benchId}: ${String(matrix.reason)}`,
        );
      }
    }
    return found;
  }
}
