import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import {
  type ReviewPickSet,
  reviewPickSetSchema,
} from '#src/review-picks/contracts/review-pick-set.ts';

export const adaId = '00000000-0000-4000-8000-00000000000a';
export const graceId = '00000000-0000-4000-8000-00000000000b';
export const graceWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
export const now = new Date('2026-11-26T12:00:00.000Z');
export const resetsAt = new Date('2026-12-01T00:00:00.000Z');
export const nodeId = 'PR_kwDOcart1';

export const cartPull: PullRequestTarget = {
  connectionId: 'conn-acme',
  kind: 'owned',
  installationId: '7',
  repository: 'acme-labs/storefront',
  number: 12,
  title: 'Round cart totals',
  headSha: 'bbb222',
};

/** Made-up pick sets for acme-labs/storefront. */
export class ReviewPicksFixtures {
  static set(props: Partial<ReviewPickSet> = {}): ReviewPickSet {
    return reviewPickSetSchema.parse({
      nodeId,
      headSha: 'bbb222',
      status: 'picked',
      picks: [
        {
          path: 'src/cart.ts',
          hunkId: 'src/cart.ts@-10,2+10,2',
          header: '@@ -10,2 +10,2 @@ roundTotal',
          newStart: 10,
          newEnd: 11,
          reason: 'Rounds half up where the receipt rounds half even.',
          lines: [
            { kind: 'removed', text: 'return Math.floor(total);' },
            { kind: 'added', text: 'return Math.round(total);' },
          ],
          moreLines: 3,
        },
      ],
      truncated: false,
      dropped: 0,
      model: 'gpt-test',
      failure: null,
      pickedAt: new Date('2026-11-25T09:30:00.000Z'),
      ...props,
    });
  }
}
