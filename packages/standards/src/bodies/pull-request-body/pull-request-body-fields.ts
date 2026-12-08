import { z } from 'zod';

import { pullRequestBody } from '#src/bodies/pull-request-body.js';

/** The fields a caller authors a pull request body from. Title parts, branches, reviewers and labels are not body content. The prose limits are the ones `pullRequestBody` states. */
export const pullRequestBodyFieldsSchema = pullRequestBody.schema
  .pick({ whatWasChanged: true, whyWasItChanged: true, otsMaterials: true })
  .extend({
    ticketId: z.string().min(1).optional(),
    ticketUrl: z.url().optional(),
  });

export type PullRequestBodyFields = z.input<typeof pullRequestBodyFieldsSchema>;
