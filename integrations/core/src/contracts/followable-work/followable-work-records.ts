import { z } from 'zod';

/** The most matches a search for followable work answers. */
export const maxFollowableWorkMatches = 50;

export const followableWorkSchema = z.object({
  key: z.string().min(1).describe('The provider’s readable key for the work.'),
  summary: z.string().describe('The title the provider shows for the work.'),
  kind: z
    .enum(['idea', 'epic'])
    .describe(
      'An idea is planned in a discovery project and implemented by epics; an epic holds the tickets.',
    ),
});

export type FollowableWork = z.infer<typeof followableWorkSchema>;
