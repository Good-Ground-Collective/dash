import {
  followableProjectPageSchema,
  followableProjectSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

export const githubProjectFollowConnectionParamsSchema = z.object({
  id: z.uuid().describe('The GitHub connection.'),
});

export const githubProjectFollowParamsSchema =
  githubProjectFollowConnectionParamsSchema.extend({
    projectId: z.string().min(1).max(200).describe('The Project’s node id.'),
  });

export const githubProjectChoicesQuerySchema = z.object({
  after: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('The previous page’s `nextCursor`. Omit it for the first page.'),
});

export const githubProjectFollowBodySchema = followableProjectSchema;

/** The Projects a person follows on one connection. Following and unfollowing answer it whole, so the page can show it without reading again. */
export const githubProjectFollowsSchema = z.object({
  follows: z.array(followableProjectSchema),
});

export const githubProjectChoicesSchema = followableProjectPageSchema;

export type GithubProjectFollowList = z.infer<
  typeof githubProjectFollowsSchema
>;
