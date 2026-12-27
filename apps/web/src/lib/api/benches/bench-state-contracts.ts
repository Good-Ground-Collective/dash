import { z } from 'zod';
import { reportedCharacterHueSchema } from '#lib/theme/character-hue.ts';

const timestampSchema = z.iso.datetime({ offset: true });
const byteCountSchema = z.number().min(0);

const sandboxRuntimeSchema = z.object({
  name: z.string(),
  version: z.string(),
});

const taskSandboxSchema = z.object({
  ready: z.boolean(),
  reason: z.string().optional().catch(undefined).optional(),
  runtime: sandboxRuntimeSchema.optional().catch(undefined).optional(),
});

const benchTasksSchema = z.object({
  sandbox: taskSandboxSchema.optional().catch(undefined).optional(),
});

export const benchInfoSchema = z.object({
  hostname: z.string(),
  os: z.object({ name: z.string(), version: z.string() }),
  architecture: z.string(),
  cpu: z.object({ model: z.string(), cores: z.number() }),
  memoryTotalBytes: byteCountSchema,
  daemonVersion: z.string(),
  tasks: benchTasksSchema
    .optional()
    .catch(undefined)
    .optional()
    .describe(
      'What the bench can run tasks with. A part that can’t be read counts as unreported, so it never costs the rest of the report.',
    ),
});

export const benchProcessSchema = z.object({
  name: z.string(),
  running: z.boolean(),
  instances: z.number().min(0),
  cpuPercent: z
    .number()
    .min(0)
    .describe('Combined, as a percentage of one core, so it can pass 100.'),
  memoryBytes: byteCountSchema,
});

export const benchHarnessSchema = z.object({
  id: z.string(),
  version: z.string().describe('The installed version.'),
});

/** One bench as Mission Control last heard it, from `GET /api/benches` and `bench.updated`. */
export const benchStateSchema = z.object({
  benchId: z.string(),
  name: z.string(),
  hue: reportedCharacterHueSchema,
  info: benchInfoSchema
    .nullable()
    .describe('`null` until the bench reports what it is.'),
  processes: z
    .object({ processes: z.array(benchProcessSchema) })
    .nullable()
    .describe('`null` until the bench reports its watched processes.'),
  harnesses: z
    .object({ harnesses: z.array(benchHarnessSchema) })
    .nullable()
    .describe('`null` until the bench reports its harnesses.'),
  lastReportedAt: timestampSchema
    .nullable()
    .describe('`null` for a bench that has never reported.'),
});

export const benchStatesSchema = z.object({
  benches: z.array(benchStateSchema),
});

/** One resource sample, as the daemon measured it. */
export const benchMetricSampleSchema = z.object({
  sampledAt: timestampSchema,
  cpuPercent: z.number().min(0).max(100),
  memory: z.object({ usedBytes: byteCountSchema, totalBytes: byteCountSchema }),
  disks: z.array(
    z.object({
      volume: z.string(),
      usedBytes: byteCountSchema,
      totalBytes: byteCountSchema,
    }),
  ),
  network: z
    .object({ bytesIn: byteCountSchema, bytesOut: byteCountSchema })
    .describe('Bytes moved since the previous sample.'),
});

const rollupStatisticSchema = z.object({
  average: z.number(),
  maximum: z.number(),
});

export const benchMetricRollupSchema = z.object({
  bucketStart: timestampSchema,
  sampleCount: z.number(),
  cpuPercent: rollupStatisticSchema,
  memoryUsedBytes: rollupStatisticSchema,
  diskUsedBytes: rollupStatisticSchema.describe(
    'Space in use summed across all volumes.',
  ),
  networkBytesIn: rollupStatisticSchema,
  networkBytesOut: rollupStatisticSchema,
});

/** `GET /api/benches/:benchId/metrics`: raw samples for the part of the range in the last 48 hours, 5-minute rollups before that. */
export const benchMetricSeriesSchema = z.object({
  benchId: z.string(),
  from: timestampSchema,
  to: timestampSchema,
  samples: z.array(benchMetricSampleSchema),
  rollups: z.array(benchMetricRollupSchema),
});

export type TaskSandbox = z.infer<typeof taskSandboxSchema>;
export type BenchInfo = z.infer<typeof benchInfoSchema>;
export type BenchProcess = z.infer<typeof benchProcessSchema>;
export type BenchHarness = z.infer<typeof benchHarnessSchema>;
export type BenchState = z.infer<typeof benchStateSchema>;
export type BenchMetricSample = z.infer<typeof benchMetricSampleSchema>;
export type BenchMetricRollup = z.infer<typeof benchMetricRollupSchema>;
export type BenchMetricSeries = z.infer<typeof benchMetricSeriesSchema>;
