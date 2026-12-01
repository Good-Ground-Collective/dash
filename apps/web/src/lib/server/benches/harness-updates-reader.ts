import { z } from 'zod';
import type { BenchHarnessMatrix } from '#lib/api/benches/harness-updates-contracts.ts';
import { HttpHarnessUpdates } from '#lib/api/benches/harness-updates.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';

export const harnessUpdatesReaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type HarnessUpdatesReaderProps = z.input<
  typeof harnessUpdatesReaderPropsSchema
>;

/** Reads each bench's harnesses with their latest versions and updates for the Benches pages. A bench whose harnesses can't be read is left out, and its harnesses show versions only. */
export interface HarnessUpdatesReader {
  readonly read: (props: {
    fetch: typeof fetch;
    benchIds: readonly string[];
  }) => Promise<Record<string, BenchHarnessMatrix>>;
}

export class MissionControlHarnessUpdatesReader implements HarnessUpdatesReader {
  private readonly apiBaseUrl: string;

  constructor(props: HarnessUpdatesReaderProps) {
    this.apiBaseUrl = harnessUpdatesReaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (props: {
    fetch: typeof fetch;
    benchIds: readonly string[];
  }): Promise<Record<string, BenchHarnessMatrix>> => {
    const client = new HttpHarnessUpdates({
      baseUrl: this.apiBaseUrl,
      fetch: props.fetch,
    });
    const matrices = await Promise.allSettled(
      props.benchIds.map((benchId) => client.matrix({ benchId })),
    );

    const found: Record<string, BenchHarnessMatrix> = {};
    for (const [index, matrix] of matrices.entries()) {
      const benchId = props.benchIds[index] ?? '';
      if (matrix.status === 'fulfilled') {
        found[benchId] = matrix.value;
      } else {
        console.warn(
          `Mission Control did not send the harnesses of bench ${benchId}: ${String(matrix.reason)}`,
        );
      }
    }
    return found;
  };
}
