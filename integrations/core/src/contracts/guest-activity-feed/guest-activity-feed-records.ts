import { z } from 'zod';

import { activitySchema } from '#src/contracts/activity-feed-records.ts';

export const guestActivityQuerySchema = z.object({
  connectionId: z
    .uuid()
    .describe(
      'The connection the token belongs to. Providers keep what they remember between reads, such as the validators for conditional requests, under it and never share it with another connection.',
    ),
  organization: z.string().min(1).describe('The organization to read.'),
  token: z
    .string()
    .min(1)
    .describe('The person’s token, in the clear, for this read only.'),
});

/** What one token shows of a person’s work in one organization, in the same shape an installation shows. Lists the provider offers no way to read for a person, such as releases and default branches, are empty. */
export const guestActivitySchema = activitySchema.extend({
  viewerLogin: z
    .string()
    .min(1)
    .describe(
      'The person the token acts as, which the searches were made for.',
    ),
});

export type GuestActivityQuery = z.infer<typeof guestActivityQuerySchema>;
export type GuestActivity = z.infer<typeof guestActivitySchema>;
