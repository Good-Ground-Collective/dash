import { z } from 'zod';

import { benchMetricsPayloadSchema } from '#src/benches/contracts/bench-report.ts';

export const benchMetricSampleSchema = benchMetricsPayloadSchema;

export type BenchMetricSample = z.infer<typeof benchMetricSampleSchema>;

const rollupStatisticSchema = z.object({
  average: z.number(),
  maximum: z.number(),
});

export const benchMetricRollupSchema = z.object({
  bucketStart: z.iso
    .datetime({ offset: true })
    .describe('The start of the 5-minute window, in UTC.'),
  sampleCount: z.int().positive().describe('How many samples the window held.'),
  cpuPercent: rollupStatisticSchema,
  memoryUsedBytes: rollupStatisticSchema,
  diskUsedBytes: rollupStatisticSchema.describe(
    'Space in use summed across all volumes.',
  ),
  networkBytesIn: rollupStatisticSchema,
  networkBytesOut: rollupStatisticSchema,
});

export type BenchMetricRollup = z.infer<typeof benchMetricRollupSchema>;

export const benchMetricsQuerySchema = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
  })
  .refine((range) => Date.parse(range.from) < Date.parse(range.to), {
    message: '`from` must be before `to`',
    path: ['from'],
  });

export const benchMetricSeriesSchema = z.object({
  benchId: z.string(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  samples: z
    .array(benchMetricSampleSchema)
    .describe(
      'Full-detail samples for the part of the range inside the last 48 hours, oldest first.',
    ),
  rollups: z
    .array(benchMetricRollupSchema)
    .describe(
      '5-minute rollups for the part of the range before that, oldest first.',
    ),
});

export type BenchMetricSeries = z.infer<typeof benchMetricSeriesSchema>;
