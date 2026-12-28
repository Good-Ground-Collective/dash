import {
  type GuestPullRequestReviewWriter,
  type IntegrationRegistry,
  type PullRequestReviewWriter,
  type SubmittedPullRequestReview,
  guestPullRequestReviewCapability,
  PullRequestReviewForbiddenError as ProviderReviewForbiddenError,
  pullRequestReviewCapability,
} from '@dash/integrations-core';
import type { z } from 'zod';

import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { LinkedLogins } from '#src/connections/services/linked-logins/linked-logins.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { PullReviewSubmissionRow } from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import {
  pullReviewInputSchema,
  type PostedPullReview,
  type PullReviewInput,
} from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import {
  GithubLoginNotLinkedError,
  PullRequestGuestTokenUnreadableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import type { ReviewTargetRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { PullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';
import { PullReviewPermissionWording } from '#src/github-feed/services/pull-review-submissions/pull-review-permission-wording.ts';
import {
  ReviewGuestTokenNotYoursError,
  ReviewHeadMovedError,
  ReviewNotOpenError,
  ReviewOwnPullRequestError,
  ReviewTokenLoginMismatchError,
} from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import {
  type CodedError,
  ReviewFailureTranslation,
} from '#src/github-feed/services/pull-review-submissions/review-failure-translation.ts';
import { AfterAnswer } from '#src/github-feed/services/pull-review-submissions/after-answer.ts';
import {
  recordedPullReviewSubmissionsPropsSchema,
  type ReviewGuestVault,
} from '#src/github-feed/services/pull-review-submissions/recorded-pull-review-submissions-props.ts';
import { SubmissionAnswers } from '#src/github-feed/services/pull-review-submissions/submission-answers.ts';
import type { PullReviewThrottle } from '#src/github-feed/services/pull-review-throttle/pull-review-throttle.ts';

export interface PullReviewSubmissions {
  /** Posts the review and records it, answering with the connection that posted it and whether the key had been used before. A key already used answers from its record without calling GitHub: the recorded review, the stored failure's error, `ReviewInProgressError` while the review is being posted, or `ReviewOutcomeUnknownError` once a record has stayed pending for more than five minutes, and `ReviewKeyReusedError` when the key was used for a different review. A key is kept across retries of the same attempt, while it is pending or failed with `ReviewOutcomeUnknownError`; after any other failure a new key is needed to try again. Input failing `pullReviewInputSchema` rejects with a validation error before any lookup. Otherwise rejects with `PullRequestUnknownError` for a pull request outside the workspace's connections, `ReviewNotOpenError`, `ReviewHeadMovedError`, `GithubLoginNotLinkedError`, `ReviewGuestTokenNotYoursError`, `ReviewTokenLoginMismatchError`, `ReviewOwnPullRequestError` and `ReviewThrottledError` before any call. Once GitHub is called, a failure is recorded on a best-effort basis (a failed write is logged and dropped) and rejects with a coded error, and `ReviewOutcomeUnknownError` when GitHub may already have the review. */
  submit(input: PullReviewInput): Promise<PostedPullReview>;
}

type ValidInput = z.output<typeof pullReviewInputSchema>;

/**
 * Posts a person's pull request review to GitHub and keeps the record of it. A connection the
 * person made comes before anyone else's, so their own guest token is used ahead of a
 * colleague's installation; after that an owned connection comes before a guest one. Through an
 * owned connection the review is posted as the person through the App. A guest token is only
 * used by the person who added it, and only when it posts as the GitHub login they linked.
 * Nobody without a linked login can review. The review carries the commit the person saw, and is refused
 * before any call when the pull request moved on, is closed, is the person's own, or the person
 * has posted too many reviews. A pending record is written before GitHub is called and finished
 * after, so a key used twice never posts twice. A review is never retried: when GitHub's answer
 * is unknown, the person is told to check the pull request's reviews first.
 */
export class RecordedPullReviewSubmissions implements PullReviewSubmissions {
  private readonly targets: ReviewTargetRepository;
  private readonly submissions: PullReviewSubmissionRepository;
  private readonly logins: LinkedLogins;
  private readonly ownedGithub: () =>
    Pick<OwnedConnections, 'writeAsPerson'> | undefined;
  private readonly guestTokens: ReviewGuestVault | null;
  private readonly owned: PullRequestReviewWriter | null;
  private readonly guest: GuestPullRequestReviewWriter | null;
  private readonly throttle: PullReviewThrottle;
  private readonly now: () => Date;
  private readonly afterAnswer: AfterAnswer;

  constructor(props: z.input<typeof recordedPullReviewSubmissionsPropsSchema>) {
    const valid = recordedPullReviewSubmissionsPropsSchema.parse(props);
    this.targets = valid.targets;
    this.submissions = valid.submissions;
    this.logins = new LinkedLogins(valid);
    this.ownedGithub = valid.ownedGithub;
    this.guestTokens = valid.guestTokens;
    this.owned = valid.owned;
    this.guest = valid.guest;
    this.throttle = valid.throttle;
    this.now = valid.now;
    this.afterAnswer = new AfterAnswer({ logger: valid.logger });
  }

  async submit(props: PullReviewInput): Promise<PostedPullReview> {
    const input = pullReviewInputSchema.parse(props);
    const target = await this.targets.reviewTargetFor({
      workspaceId: input.workspaceId,
      userId: input.userId,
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
      return SubmissionAnswers.replayed(earlier, input, this.now());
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
      LinkedLogins.same(target.author, postedAs)
    ) {
      throw new ReviewOwnPullRequestError();
    }
    this.throttle.attempt({ userId: input.userId });

    const { row, replayed } = await this.submissions.begin({
      workspaceId: input.workspaceId,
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
      requestedAt: this.now(),
    });
    if (replayed) {
      return SubmissionAnswers.replayed(row, input, this.now());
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
      throw await this.fail(input.workspaceId, target, row, failure);
    }

    const finishedAt = this.now();
    await this.afterAnswer.bestEffort('finish the review record', async () =>
      this.submissions.finish({
        workspaceId: input.workspaceId,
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
    workspaceId: string,
    target: ReviewTarget,
    row: PullReviewSubmissionRow,
    error: Error,
  ): Promise<CodedError> {
    const translated = ReviewFailureTranslation.of(error, target);
    await this.afterAnswer.bestEffort(
      'finish the failed review record',
      async () =>
        this.submissions.finish({
          workspaceId,
          userId: row.userId,
          id: row.id,
          finishedAt: this.now(),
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
    await this.afterAnswer.bestEffort('record guest review access', async () =>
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
    const linkedLogin = await this.logins.githubLoginOf({ userId });
    if (linkedLogin === null) {
      throw new GithubLoginNotLinkedError();
    }
    if (target.kind === 'owned') {
      return linkedLogin;
    }

    const owner = PullReviewPermissionWording.ownerOf(target);
    if (target.connectedBy !== userId) {
      throw new ReviewGuestTokenNotYoursError({ owner });
    }

    const known = await this.guestTokens?.reviewAccess({
      connectionId: target.connectionId,
    });
    if (known === null || known === undefined) {
      throw new PullRequestGuestTokenUnreadableError();
    }
    if (!LinkedLogins.same(known.viewerLogin, linkedLogin)) {
      throw new ReviewTokenLoginMismatchError({
        owner,
        tokenLogin: known.viewerLogin,
        linkedLogin,
      });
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
    guestTokens: ReviewGuestVault | null;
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
