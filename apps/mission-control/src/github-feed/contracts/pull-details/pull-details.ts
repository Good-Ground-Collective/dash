import { pullRequestDetailsSchema } from '@dash/integrations-core';
import { z } from 'zod';

export const pullDetailsSchema = pullRequestDetailsSchema.extend({
  id: z.string().min(1).describe('The GitHub node id of the pull request.'),
  connectionKind: z
    .enum(['owned', 'guest'])
    .describe('Which kind of connection the pull request was read through.'),
});

export type PullDetails = z.infer<typeof pullDetailsSchema>;
