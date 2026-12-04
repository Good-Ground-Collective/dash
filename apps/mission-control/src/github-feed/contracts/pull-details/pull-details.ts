import { pullRequestDetailsSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { ticketLinksSchema } from '#src/github-feed/contracts/pull-details/mentioned-ticket.ts';

export const pullDetailsSchema = pullRequestDetailsSchema.extend({
  id: z.string().min(1).describe('The GitHub node id of the pull request.'),
  connectionKind: z
    .enum(['owned', 'guest'])
    .describe('Which kind of connection the pull request was read through.'),
  ticketLinks: ticketLinksSchema,
});

export type PullDetails = z.infer<typeof pullDetailsSchema>;
