import { expect } from 'vitest';

import { InMemoryLinkedAccountRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import {
  FakeOwnedWriter,
  FakeReviewWriter,
} from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import { InMemoryPullReviewSubmissions } from '#src/github-feed/__tests__/support/pull-reviews/in-memory-pull-review-submissions.ts';
import {
  connectionId,
  PullReviewStateSetup,
  reviewHeadSha,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { RecordingGuestTokens } from '#src/github-feed/__tests__/support/pull-reviews/recording-guest-tokens.ts';
import type { PullReviewInput } from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import { RecordedPullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/pull-review-submissions.ts';
import {
  type PullReviewThrottle,
  WindowPullReviewThrottle,
} from '#src/github-feed/services/pull-review-throttle/pull-review-throttle.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const secondKey = '30000000-0000-4000-8000-000000000002';
export const firstKey = '30000000-0000-4000-8000-000000000001';

/** A submitter of pull request reviews over fakes, with every call the fakes saw and every record written. */
export class PullReviewSubmissionsSetup {
  readonly records = new InMemoryPullReviewSubmissions();
  readonly ownedWriter = new FakeReviewWriter();
  readonly guestWriter = new FakeReviewWriter();
  readonly ownedGithub = new FakeOwnedWriter();
  readonly guestTokens = new RecordingGuestTokens();
  readonly linkedAccounts = new InMemoryLinkedAccountRepository();
  target: ReviewTarget | null = PullReviewStateSetup.owned();
  /** The GitHub login Ada has linked when the submitter is made, or `null` for none. */
  linkedLogin: string | null = 'Ada-Example';
  ownedGithubAvailable = true;
  readonly warnings: string[] = [];
  loggerFailure: Error | null = null;

  async submitter(
    props: {
      owned?: boolean;
      guest?: boolean;
      guestTokens?: boolean;
      throttle?: PullReviewThrottle;
      now?: () => Date;
    } = {},
  ): Promise<RecordedPullReviewSubmissions> {
    if (this.linkedLogin !== null) {
      LinkedGithubAccounts.link({
        linkedAccounts: this.linkedAccounts,
        userId: adaId,
        login: this.linkedLogin,
      });
    }
    const throttle = props.throttle ?? new WindowPullReviewThrottle();
    return new RecordedPullReviewSubmissions({
      targets: { reviewTargetFor: async () => this.target },
      submissions: this.records,
      linkedAccounts: this.linkedAccounts,
      ownedGithub: () =>
        this.ownedGithubAvailable ? this.ownedGithub : undefined,
      guestTokens: props.guestTokens === false ? null : this.guestTokens,
      owned: props.owned === false ? null : this.ownedWriter,
      guest: props.guest === false ? null : this.guestWriter,
      throttle,
      logger: {
        warn: (message) => {
          if (this.loggerFailure !== null) {
            throw this.loggerFailure;
          }
          this.warnings.push(message);
        },
      },
      now: props.now,
    });
  }

  expectNoCallAndNoRecord(): void {
    expect(this.ownedWriter.submissions).toEqual([]);
    expect(this.guestWriter.submissions).toEqual([]);
    expect(this.records.rows).toEqual([]);
  }

  useGuestTarget(overrides: Partial<ReviewTarget> = {}): void {
    this.target = PullReviewStateSetup.guest(overrides);
    this.linkedLogin = 'Guest-Login';
    this.guestTokens.tokens.set(connectionId, {
      organization: 'acme-labs',
      viewerLogin: 'guest-login',
      token: 'synthetic-guest-token',
    });
  }

  static input(overrides: Partial<PullReviewInput> = {}): PullReviewInput {
    return {
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      id: 'PR_7',
      event: 'APPROVE',
      body: 'Looks good.',
      commitId: reviewHeadSha,
      idempotencyKey: firstKey,
      ...overrides,
    };
  }
}
