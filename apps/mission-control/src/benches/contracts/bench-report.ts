import {
  benchHarnesses,
  benchInfo,
  benchMetrics,
  benchProcesses,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentIdentifierSchema } from '#src/auth/contracts/service-account.ts';

export const benchReportParamsSchema = z.object({
  benchId: agentIdentifierSchema.describe(
    'The bench the report is for, as on its service account. A key may report only for its own bench.',
  ),
});

/** `bench.info` at any 1.x version. Unknown fields are dropped and any other major is refused. */
export const benchInfoMessageSchema = benchInfo.schema;

/** `bench.metrics` at any 1.x version. */
export const benchMetricsMessageSchema = benchMetrics.schema;

/** `bench.processes` at any 1.x version. */
export const benchProcessesMessageSchema = benchProcesses.schema;

/** `bench.harnesses` at any 1.x version. */
export const benchHarnessesMessageSchema = benchHarnesses.schema;

export const benchInfoPayloadSchema = benchInfo.payload;
export const benchMetricsPayloadSchema = benchMetrics.payload;
export const benchProcessesPayloadSchema = benchProcesses.payload;
export const benchHarnessesPayloadSchema = benchHarnesses.payload;

export type BenchInfoMessage = z.infer<typeof benchInfoMessageSchema>;
export type BenchMetricsMessage = z.infer<typeof benchMetricsMessageSchema>;
export type BenchProcessesMessage = z.infer<typeof benchProcessesMessageSchema>;
export type BenchHarnessesMessage = z.infer<typeof benchHarnessesMessageSchema>;

export const benchSampleOutcomes = ['created', 'duplicate', 'expired'] as const;

export const benchMetricsReceiptSchema = z.object({
  outcome: z
    .enum(benchSampleOutcomes)
    .describe(
      '`created` for a new sample, `duplicate` for one already stored at that sample time, and `expired` for one older than raw samples are kept, which is dropped.',
    ),
});

export type BenchMetricsReceipt = z.infer<typeof benchMetricsReceiptSchema>;
