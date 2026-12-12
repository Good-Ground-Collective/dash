import { z } from 'zod';
import type { BenchTooling } from '#lib/api/benches/bench-tooling-contracts.ts';
import { HttpBenchTooling } from '#lib/api/benches/bench-tooling.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';

export const benchToolingReaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type BenchToolingReaderProps = z.input<
  typeof benchToolingReaderPropsSchema
>;

/** Reads each bench's daemon and plugin versions for the Benches pages. A bench whose versions can't be read is left out, and shows no versions. */
export interface BenchToolingReader {
  readonly read: (props: {
    fetch: typeof fetch;
    benchIds: readonly string[];
  }) => Promise<Record<string, BenchTooling>>;
}

export class MissionControlBenchToolingReader implements BenchToolingReader {
  private readonly apiBaseUrl: string;

  constructor(props: BenchToolingReaderProps) {
    this.apiBaseUrl = benchToolingReaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (props: {
    fetch: typeof fetch;
    benchIds: readonly string[];
  }): Promise<Record<string, BenchTooling>> => {
    const client = new HttpBenchTooling({
      baseUrl: this.apiBaseUrl,
      fetch: props.fetch,
    });
    const answers = await Promise.allSettled(
      props.benchIds.map((benchId) => client.read({ benchId })),
    );

    const found: Record<string, BenchTooling> = {};
    for (const [index, answer] of answers.entries()) {
      const benchId = props.benchIds[index] ?? '';
      if (answer.status === 'fulfilled') {
        found[benchId] = answer.value;
      } else {
        console.warn(
          `Mission Control did not send the tooling of bench ${benchId}: ${String(answer.reason)}`,
        );
      }
    }
    return found;
  };
}
