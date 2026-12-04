import {
  type GuestPullRequestReviewWriter,
  type IntegrationRegistry,
  type PullRequestReviewWriter,
  type SubmittedPullRequestReview,
  guestPullRequestReviewCapability,
  PullRequestReviewForbiddenError as ProviderReviewForbiddenError,
  pullRequestReviewCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import { GithubAuthorizeAgainError } from '#src/connections/errors.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { PullReviewSubmissionRow } from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import {
  pullReviewInputSchema,
  type PostedPullReview,
  type PullReviewInput,
} from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import {
  PullRequestGuestTokenUnreadableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import type { ReviewTargetRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { PullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';
import {
  ReviewHeadMovedError,
  ReviewNotOpenError,
  ReviewOwnPullRequestError,
} from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import {
  type CodedError,
  ReviewFailureTranslation,
} from '#src/github-feed/services/pull-review-submissions/review-failure-translation.ts';
import { AfterAnswer } from '#src/github-feed/services/pull-review-submissions/after-answer.ts';
import { SubmissionAnswers } from '#src/github-feed/services/pull-review-submissions/submission-answers.ts';
import {
  type PullReviewThrottle,
  WindowPullReviewThrottle,
} from '#src/github-feed/services/pull-review-throttle/pull-review-throttle.ts';

export interface PullReviewSubmissions {
  /** Posts the review and records it, answering with the connection that posted it and whether the key had been used before. A key already used answers from its record without calling GitHub: the recorded review, the stored failure's error, or `ReviewInProgressError`, and `ReviewKeyReusedError` when the key was used for a different review. A key is kept across retries of the same attempt, while it is pending or failed with `ReviewOutcomeUnknownError`; after any other failure a new key is needed to try again. Rejects with `PullRequestUnknownError` for a pull request outside the person's connections, `ReviewNotOpenError`, `ReviewHeadMovedError`, `ReviewOwnPullRequestError` and `ReviewThrottledError` before any call, and `ReviewInProgressError` for a key whose review is still being posted. Once GitHub is called, every failure is recorded and rejects with a coded error, and `ReviewOutcomeUnknownError` when GitHub may already have the review. */
  submit(input: PullReviewInput): Promise<PostedPullReview>;
}

type GuestVault = Pick<
  GithubGuestVault,
  'open' | 'reviewAccess' | 'recordReviewAccess'
>;
type ValidInput = z.output<typeof pullReviewInputSchema>;

const recordedPullReviewSubmissionsPropsSchema = z.object({
  targets: z.custom<ReviewTargetRepository>(),
  submissions: z.custom<PullReviewSubmissionRepository>(),
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
  ownedGithub:
    z.custom<() => Pick<OwnedConnections, 'writeAsPerson'> | undefined>(),
  guestTokens: z
    .custom<GuestVault>()
    .nullable()
    .describe('Null leaves guest connections unable to post.'),
  owned: z
    .custom<PullRequestReviewWriter>()
    .nullable()
    .describe('Null when GitHub offers no review post for owned connections.'),
  guest: z
    .custom<GuestPullRequestReviewWriter>()
    .nullable()
    .describe('Null when GitHub offers no review post for guest tokens.'),
  throttle: z
    .custom<PullReviewThrottle>()
    .default(() => new WindowPullReviewThrottle()),
});

/**
 * Posts a person's pull request review to GitHub and keeps the record of it. A pull request
 * an owned connection reaches is reviewed as the person through the App, and only one no owned
 * connection reaches is reviewed with a guest token. The review carries the commit the person
 * saw, and is refused before any call when the pull request moved on, is closed, is the
 * person's own, or the person has posted too many reviews. A pending record is written before
 * GitHub is called and finished after, so a key used twice never posts twice. A review is never
 * retried: when GitHub's answer is unknown, the person is told to check the pull request's
 * reviews first.
 */
export class RecordedPullReviewSubmissions implements PullReviewSubmissions {
  private readonly targets: ReviewTargetRepository;
  private readonly submissions: PullReviewSubmissionRepository;
  private readonly linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
  private readonly ownedGithub: () =>
    Pick<OwnedConnections, 'writeAsPerson'> | undefined;
  private readonly guestTokens: GuestVault | null;
  private readonly owned: PullRequestReviewWriter | null;
  private readonly guest: GuestPullRequestReviewWriter | null;
  private readonly throttle: PullReviewThrottle;

  constructor(props: z.input<typeof recordedPullReviewSubmissionsPropsSchema>) {
    const valid = recordedPullReviewSubmissionsPropsSchema.parse(props);
    this.targets = valid.targets;
    this.submissions = valid.submissions;
    this.linkedAccounts = valid.linkedAccounts;
    this.ownedGithub = valid.ownedGithub;
    this.guestTokens = valid.guestTokens;
    this.owned = valid.owned;
    this.guest = valid.guest;
    this.throttle = valid.throttle;
  }

  async submit(props: PullReviewInput): Promise<PostedPullReview> {
    const input = pullReviewInputSchema.parse(props);
    const target = await this.targets.reviewTargetFor({
      connectedBy: input.userId,
      nodeId: input.id,
    });
    if (target === null) {
      throw new PullRequestUnknownError({ id: input.id });
    }

    const earlier = await this.submissions.findByKey({
      userId: input.userId,
      idempotencyKey: input.idempotencyKey,
    });
    if (earlier !== null) {
      return SubmissionAnswers.replayed(earlier, input);
    }

    if (target.state !== 'open') {
      throw new ReviewNotOpenError();
    }
    if (input.commitId !== target.headSha) {
      throw new ReviewHeadMovedError();
    }

    const postedAs = await this.postedAsFor(target, input.userId);
    if (
      input.event !== 'COMMENT' &&
      target.author?.toLowerCase() === postedAs.toLowerCase()
    ) {
      throw new ReviewOwnPullRequestError();
    }
    this.throttle.attempt({ userId: input.userId });

    const { row, replayed } = await this.submissions.begin({
      userId: input.userId,
      idempotencyKey: input.idempotencyKey,
      pullRequestId: input.id,
      connectionId: target.connectionId,
      connectionKind: target.kind,
      repository: target.repository,
      number: target.number,
      event: input.event,
      body: input.body ?? null,
      commitId: input.commitId,
      postedAs,
      requestedAt: new Date(),
    });
    if (replayed) {
      return SubmissionAnswers.replayed(row, input);
    }

    return this.post(target, input, row);
  }

  private async post(
    target: ReviewTarget,
    input: ValidInput,
    row: PullReviewSubmissionRow,
  ): Promise<PostedPullReview> {
    let review: SubmittedPullRequestReview;
    try {
      review = await this.callGithub(target, input);
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error('A review post failed', { cause: error });
      throw await this.fail(target, row, failure);
    }

    const finishedAt = new Date();
    await AfterAnswer.bestEffort('finish the review record', async () =>
      this.submissions.finish({
        userId: input.userId,
        id: row.id,
        finishedAt,
        outcome: {
          status: 'submitted',
          githubReviewId: review.id,
          githubReviewUrl: review.url,
        },
      }),
    );
    await this.rememberGuestAccess(target, 'granted');

    return SubmissionAnswers.fresh({ row, review, finishedAt });
  }

  private async callGithub(
    target: ReviewTarget,
    input: ValidInput,
  ): Promise<SubmittedPullRequestReview> {
    const review = {
      repository: target.repository,
      number: target.number,
      event: input.event,
      body: input.body,
      commitSha: input.commitId,
    };

    if (target.kind === 'owned') {
      const github = this.ownedGithub();
      const owned = this.owned;
      if (github === undefined || owned === null) {
        throw ReviewFailureTranslation.unreachable(target);
      }
      return github.writeAsPerson({
        userId: input.userId,
        write: (accessToken) => owned.submit({ ...review, accessToken }),
      });
    }

    const opened = await this.guestTokens?.open({
      connectionId: target.connectionId,
    });
    if (opened === null || opened === undefined) {
      throw new PullRequestGuestTokenUnreadableError();
    }
    if (this.guest === null) {
      throw ReviewFailureTranslation.unreachable(target);
    }
    return this.guest.submit({
      ...review,
      connectionId: target.connectionId,
      token: opened.token,
    });
  }

  private async fail(
    target: ReviewTarget,
    row: PullReviewSubmissionRow,
    error: Error,
  ): Promise<CodedError> {
    const translated = ReviewFailureTranslation.of(error, target);
    await AfterAnswer.bestEffort('finish the failed review record', async () =>
      this.submissions.finish({
        userId: row.userId,
        id: row.id,
        finishedAt: new Date(),
        outcome: { status: 'failed', errorCode: translated.code },
      }),
    );
    if (
      error instanceof ProviderReviewForbiddenError &&
      error.missingPermission
    ) {
      await this.rememberGuestAccess(target, 'missing');
    }
    return translated;
  }

  private async rememberGuestAccess(
    target: ReviewTarget,
    access: 'granted' | 'missing',
  ): Promise<void> {
    if (target.kind !== 'guest') {
      return;
    }
    await AfterAnswer.bestEffort('record guest review access', async () =>
      this.guestTokens?.recordReviewAccess({
        connectionId: target.connectionId,
        access,
      }),
    );
  }

  private async postedAsFor(
    target: ReviewTarget,
    userId: string,
  ): Promise<string> {
    if (target.kind === 'owned') {
      const linked = await this.linkedAccounts.find({
        userId,
        provider: 'github',
      });
      if (linked === null) {
        throw new GithubAuthorizeAgainError();
      }
      return linked.account.login;
    }

    const known = await this.guestTokens?.reviewAccess({
      connectionId: target.connectionId,
    });
    if (known === null || known === undefined) {
      throw new PullRequestGuestTokenUnreadableError();
    }
    return known.viewerLogin;
  }

  /** Posts through whatever the registry offers for GitHub. */
  static fromRegistry(props: {
    registry: IntegrationRegistry;
    targets: ReviewTargetRepository;
    submissions: PullReviewSubmissionRepository;
    linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
    ownedGithub: () => Pick<OwnedConnections, 'writeAsPerson'> | undefined;
    guestTokens: GuestVault | null;
  }): RecordedPullReviewSubmissions {
    const github = ({ integration }: { integration: { provider: string } }) =>
      integration.provider === 'github';
    return new RecordedPullReviewSubmissions({
      targets: props.targets,
      submissions: props.submissions,
      linkedAccounts: props.linkedAccounts,
      ownedGithub: props.ownedGithub,
      guestTokens: props.guestTokens,
      owned:
        props.registry.offering(pullRequestReviewCapability).find(github)
          ?.implementation ?? null,
      guest:
        props.registry.offering(guestPullRequestReviewCapability).find(github)
          ?.implementation ?? null,
    });
  }
}
