import {
  adaId,
  graceId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { BeginPullReviewSubmissionProps } from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const requestedAt = new Date('2026-12-03T12:00:00.000Z');
export const finishedAt = new Date('2026-12-03T12:00:05.000Z');
export const firstKey = '30000000-0000-4000-8000-000000000001';
export const secondKey = '30000000-0000-4000-8000-000000000002';

export const asAda = { workspaceId: foundingWorkspaceId, userId: adaId };
export const asGrace = { workspaceId: foundingWorkspaceId, userId: graceId };

export const submittedOutcome = {
  status: 'submitted',
  githubReviewId: '99',
  githubReviewUrl: 'https://github.com/acme/app/pull/7#review-99',
} as const;

/** Ada's approval of acme/app#7 over her owned connection, with any field overridden. */
export class PullReviewSubmissionRequests {
  static begin(
    overrides: Partial<BeginPullReviewSubmissionProps> = {},
  ): BeginPullReviewSubmissionProps {
    return {
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      idempotencyKey: firstKey,
      pullRequestId: 'PR_1',
      connectionId: ownedId,
      connectionKind: 'owned',
      repository: 'acme/app',
      number: 7,
      event: 'APPROVE',
      body: 'Looks good.',
      commitId: 'abc123',
      postedAs: 'ada',
      requestedAt,
      ...overrides,
    };
  }
}
