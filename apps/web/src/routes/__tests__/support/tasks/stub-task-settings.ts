import { z } from 'zod';
import type { StubBench } from '#support/tasks/stub-task-benches.ts';

const minutesSchema = (range: { min: number; max: number }) =>
  z.int().min(range.min).max(range.max);

const limitsSchema = z.object({
  benchId: z.string(),
  taskTimeLimitMinutes: minutesSchema({ min: 5, max: 480 }),
  chatSilenceLimitMinutes: minutesSchema({ min: 5, max: 480 }),
  chatIdleTimeoutMinutes: minutesSchema({ min: 1, max: 120 }),
});

const settingsBodySchema = z.object({
  defaultBenchId: z.string().nullable(),
  benches: z.array(limitsSchema).optional(),
});

export type StubBenchLimits = z.infer<typeof limitsSchema>;

export interface StubSettingsAnswer {
  status: number;
  body: object;
  defaultBenchId: string | null;
  limits: StubBenchLimits[];
}

/** What Mission Control makes of `PUT /api/tasks/settings`: the default bench and limits to save, or the refusal it answers with. */
export class StubTaskSettings {
  /** Each bench's saved limits, the defaults for one never saved. */
  static limitsOf(props: {
    benches: StubBench[];
    saved: StubBenchLimits[];
  }): StubBenchLimits[] {
    return props.benches.map(
      (bench) =>
        props.saved.find((one) => one.benchId === bench.benchId) ?? {
          benchId: bench.benchId,
          taskTimeLimitMinutes: 30,
          chatSilenceLimitMinutes: 60,
          chatIdleTimeoutMinutes: 15,
        },
    );
  }

  static save(props: {
    body: string;
    benches: StubBench[];
    saved: StubBenchLimits[];
  }): StubSettingsAnswer {
    const refused = (status: number, code: string): StubSettingsAnswer => ({
      status,
      body: { code },
      defaultBenchId: null,
      limits: props.saved,
    });
    const parsed = settingsBodySchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) return refused(400, 'VALIDATION');

    const { defaultBenchId } = parsed.data;
    const bench = props.benches.find((one) => one.benchId === defaultBenchId);

    if (defaultBenchId !== null && bench === undefined) {
      return refused(404, 'BENCH_NOT_FOUND');
    }

    if (bench?.allowed === false) return refused(422, 'TASK_BENCH_NOT_PAIRED');

    const sent = parsed.data.benches ?? [];
    const limits = [
      ...props.saved.filter(
        (one) => !sent.some((entry) => entry.benchId === one.benchId),
      ),
      ...sent,
    ];
    return {
      status: 200,
      body: {
        defaultBenchId,
        benches: StubTaskSettings.limitsOf({
          benches: props.benches,
          saved: limits,
        }),
      },
      defaultBenchId,
      limits,
    };
  }
}
