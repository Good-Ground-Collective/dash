import type { z } from 'zod';

import type { pullRequestStateSchema } from '#src/github-feed/contracts/github-records.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';

/** A stored pull request a review would be posted on: where it is read plus the head commit, author and state it had when last synced. */
export interface ReviewTarget extends PullRequestTarget {
  nodeId: string;
  headSha: string;
  author: string | null;
  state: z.infer<typeof pullRequestStateSchema>;
}
