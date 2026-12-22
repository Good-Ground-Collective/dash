import { z } from 'zod';
import type { StubBench } from '#support/tasks/stub-task-benches.ts';

const settingsBodySchema = z.object({ defaultBenchId: z.string().nullable() });

export interface StubSettingsAnswer {
  status: number;
  body: object;
  defaultBenchId: string | null;
}

/** What Mission Control makes of `PUT /api/tasks/settings`: the default bench to save, or the refusal it answers with. */
export class StubTaskSettings {
  static save(props: {
    body: string;
    benches: StubBench[];
  }): StubSettingsAnswer {
    const parsed = settingsBodySchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) {
      return {
        status: 400,
        body: { code: 'VALIDATION' },
        defaultBenchId: null,
      };
    }

    const { defaultBenchId } = parsed.data;
    const bench = props.benches.find((one) => one.benchId === defaultBenchId);

    if (defaultBenchId !== null && bench === undefined) {
      return {
        status: 404,
        body: { code: 'BENCH_NOT_FOUND' },
        defaultBenchId: null,
      };
    }

    if (bench?.allowed === false) {
      return {
        status: 422,
        body: { code: 'TASK_BENCH_NOT_PAIRED' },
        defaultBenchId: null,
      };
    }

    return { status: 200, body: { defaultBenchId }, defaultBenchId };
  }
}
