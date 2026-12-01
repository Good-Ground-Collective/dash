import { z } from 'zod';

/** Where a harness update stands: asked for, taken by the bench's daemon, or ended one of three ways. */
export const benchCommandStatuses = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'deferred',
] as const;

export const benchCommandStatusSchema = z.enum(benchCommandStatuses);

export type BenchCommandStatus = z.infer<typeof benchCommandStatusSchema>;
