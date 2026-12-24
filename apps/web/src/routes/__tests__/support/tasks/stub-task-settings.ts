import { z } from 'zod';
import {
  type StubBench,
  studioMacId,
} from '#support/tasks/stub-task-benches.ts';

const minutesSchema = (range: { min: number; max: number }) =>
  z.int().min(range.min).max(range.max);

const limitsSchema = z.object({
  benchId: z.string(),
  taskTimeLimitMinutes: minutesSchema({ min: 5, max: 480 }),
  chatSilenceLimitMinutes: minutesSchema({ min: 5, max: 480 }),
  chatIdleTimeoutMinutes: minutesSchema({ min: 1, max: 120 }),
});

const changeSchema = limitsSchema.extend({
  maxSlots: z.int().min(1).max(32).nullish(),
});

const settingsBodySchema = z.object({
  defaultBenchId: z.string().nullable(),
  benches: z.array(changeSchema).optional(),
});

/** The slots each bench's tasks take: two on Studio Mac, none elsewhere. */
const slotsUsed = new Map([[studioMacId, 2]]);

export type StubBenchLimits = z.infer<typeof limitsSchema> & {
  maxSlots: number;
};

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
          maxSlots: 2,
        },
    );
  }

  /** The benches as `GET /api/tasks/benches` lists them, each with its slots. */
  static withSlots(props: { benches: StubBench[]; saved: StubBenchLimits[] }) {
    const limits = StubTaskSettings.limitsOf(props);
    return props.benches.map((bench) => ({
      ...bench,
      slots: {
        capacity:
          limits.find((one) => one.benchId === bench.benchId)?.maxSlots ?? 2,
        used: slotsUsed.get(bench.benchId) ?? 0,
      },
    }));
  }

  static save(props: {
    body: string;
    benches: StubBench[];
    saved: StubBenchLimits[];
  }): StubSettingsAnswer {
    const refused = (
      status: number,
      code: string,
      message?: string,
    ): StubSettingsAnswer => ({
      status,
      body: { code, message },
      defaultBenchId: null,
      limits: props.saved,
    });
    const parsed = settingsBodySchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => `body/${issue.path.join('/')} ${issue.message}`)
        .join(', ');
      return refused(400, 'FST_ERR_VALIDATION', message);
    }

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
      ...sent.map((entry) => ({
        ...entry,
        maxSlots:
          entry.maxSlots === undefined
            ? (props.saved.find((one) => one.benchId === entry.benchId)
                ?.maxSlots ?? 2)
            : (entry.maxSlots ?? 2),
      })),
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
