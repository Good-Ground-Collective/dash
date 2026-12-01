import { z } from 'zod';

/** A GitHub Project a person may follow, as Mission Control names it. */
export const githubProjectSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe('GitHub’s node id, which survives a rename of the Project.'),
  number: z.number().int().positive(),
  title: z.string(),
  owner: z.string().min(1),
});

/** What a person follows on one connection, which following and unfollowing answer with too. */
export const githubProjectFollowListSchema = z.object({
  follows: z.array(githubProjectSchema),
});

/** One page of the Projects a connection can read, most recently updated first. */
export const githubProjectChoicesSchema = z.object({
  projects: z.array(githubProjectSchema),
  nextCursor: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'Pass it back as `after` for older Projects; null on the last page.',
    ),
});

export type GithubProject = z.infer<typeof githubProjectSchema>;
export type GithubProjectFollowList = z.infer<
  typeof githubProjectFollowListSchema
>;
export type GithubProjectChoices = z.infer<typeof githubProjectChoicesSchema>;
