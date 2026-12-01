import { z } from 'zod';

/** Where a harness update stands: asked for, taken by the bench's daemon, or ended one of three ways. */
export const benchCommandStatuses = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'deferred',
] as const;

/**
 * How long after it was requested an unfinished update is taken as abandoned. The daemon waits up to 30 minutes for the harness to be idle and then runs for up to 15, so two hours means the bench is gone or no longer answering. The web app holds the same figure in `bench-harness-view.ts`.
 */
export const benchCommandAbandonedAfterMilliseconds = 2 * 60 * 60 * 1000;

export const benchCommandStatusSchema = z.enum(benchCommandStatuses);

export type BenchCommandStatus = z.infer<typeof benchCommandStatusSchema>;
