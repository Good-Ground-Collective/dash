import { z } from 'zod';

/** The most Projects one connection can follow, which is also the most a tracker read is asked for by id. */
export const maxFollowedProjects = 50;

export const followableProjectSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(200)
    .describe(
      'The provider’s node id, which stays the same when the Project is renamed.',
    ),
  number: z
    .int()
    .positive()
    .describe('The number the provider shows in the Project’s address.'),
  title: z
    .string()
    .max(500)
    .describe('The title the provider shows for the Project.'),
  owner: z
    .string()
    .min(1)
    .max(100)
    .describe('The account that owns the Project, as the provider shows it.'),
});

/** One page of the Projects a connection can read, most recently updated first. */
export const followableProjectPageSchema = z.object({
  projects: z.array(followableProjectSchema),
  nextCursor: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'Pass it back as `after` for the next page. Null on the last page.',
    ),
});

export type FollowableProject = z.infer<typeof followableProjectSchema>;
export type FollowableProjectPage = z.infer<typeof followableProjectPageSchema>;
