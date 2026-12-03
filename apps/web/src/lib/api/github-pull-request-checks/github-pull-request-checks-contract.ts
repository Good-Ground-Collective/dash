import { z } from 'zod';

export const checkStateSchema = z.enum(['pending', 'success', 'failure']);

export const pullRequestChecksSchema = z
  .object({
    state: checkStateSchema,
    success: z.number().int(),
    failure: z.number().int(),
    pending: z.number().int(),
  })
  .nullable();

export const checksUnreadableSchema = z
  .boolean()
  .default(false)
  .describe(
    'GitHub refused to show the checks, so null `checks` means unknown, not none. False for older feed responses.',
  );
