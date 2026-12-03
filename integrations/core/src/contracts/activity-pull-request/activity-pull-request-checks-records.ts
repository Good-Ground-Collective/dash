import { z } from 'zod';

import { checkStateSchema } from '#src/contracts/source-control-records.ts';

export const activityChecksSchema = z.object({
  state: checkStateSchema,
  success: z.int().nonnegative(),
  failure: z.int().nonnegative(),
  pending: z.int().nonnegative(),
});

/** What a pull request's head commit's checks say, and whether the provider let the connection see them. */
export const activityPullRequestChecksFields = {
  checks: activityChecksSchema
    .nullable()
    .describe(
      'Null when the head commit has no checks, or when its checks could not be read (see `checksUnreadable`).',
    ),
  checksUnreadable: z
    .boolean()
    .describe(
      'True when the provider refused to show the head commit’s checks to this connection, so null `checks` means unknown rather than none.',
    ),
};
