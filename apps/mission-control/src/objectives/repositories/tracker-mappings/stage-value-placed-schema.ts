import { z } from 'zod';

/**
 * Postgres's unique_violation on a placed value, as node-postgres reports it under Drizzle's query
 * error.
 */
export const stageValuePlacedSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal('tracker_mapping_stage_value_idx'),
  }),
});
