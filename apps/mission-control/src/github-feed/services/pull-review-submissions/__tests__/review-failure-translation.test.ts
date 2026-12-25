import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
  PullRequestReviewUnreadableError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubAuthorizeAgainError } from '#src/connections/errors.ts';
import { connectionId } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { PullReviewSubmissionsSetup } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-submissions-setup.ts';

const repository = 'acme-labs/app';

const lookupFailures = [
  {
    label: 'a missing permission on the installation',
    failure: new PullRequestReviewForbiddenError({
      repository,
      missingPermission: true,
    }),
    expected: {
      statusCode: 403,
      code: 'REVIEW_NOT_PERMITTED',
      message: expect.stringContaining('Pull requests: write'),
    },
  },
  {
    label: 'a refusal to review without a missing permission',
    failure: new PullRequestReviewForbiddenError({
      repository,
      missingPermission: false,
    }),
    expected: { statusCode: 403, code: 'PULL_REQUEST_FORBIDDEN' },
  },
  {
    label: 'a pull request GitHub does not have',
    failure: new PullRequestNotFoundError({ repository, number: 7 }),
    expected: { statusCode: 404, code: 'PULL_REQUEST_NOT_FOUND' },
  },
  {
    label: 'a rate limit',
    failure: new PullRequestRateLimitedError({
      repository,
      resetAt: new Date('2026-12-03T13:00:00Z'),
    }),
    expected: {
      statusCode: 429,
      code: 'PULL_REQUEST_RATE_LIMITED',
      resetAt: new Date('2026-12-03T13:00:00Z'),
    },
  },
];

const refusalFailures = [
  {
    label: 'GitHub’s own pull request refusal',
    failure: new PullRequestReviewRefusedError({
      repository,
      reason: 'own-pull-request',
      message: 'Can not approve your own pull request',
    }),
    expected: { statusCode: 422, code: 'REVIEW_OWN_PULL_REQUEST' },
  },
  {
    label: 'any other refusal, with GitHub’s trimmed message',
    failure: new PullRequestReviewRefusedError({
      repository,
      reason: 'other',
      message: '  Review is not allowed  ',
    }),
    expected: {
      statusCode: 422,
      code: 'REVIEW_REFUSED',
      message: 'Review is not allowed',
    },
  },
  {
    label: 'the person having to authorize the App again',
    failure: new GithubAuthorizeAgainError(),
    expected: { statusCode: 403, code: 'GITHUB_AUTHORIZE_AGAIN' },
  },
];

describe('ReviewFailureTranslation of lookup failures', () => {
  it.each(lookupFailures)(
    'records and answers $label',
    async ({ failure, expected }) => {
      const setup = new PullReviewSubmissionsSetup();
      setup.ownedWriter.failure = failure;
      const submitter = await setup.submitter();

      await expect(
        submitter.submit(PullReviewSubmissionsSetup.input()),
      ).rejects.toMatchObject(expected);

      expect(setup.records.rows).toMatchObject([
        { status: 'failed', errorCode: expected.code },
      ]);
    },
  );
});

describe('ReviewFailureTranslation of refusals', () => {
  it.each(refusalFailures)(
    'records and answers $label',
    async ({ failure, expected }) => {
      const setup = new PullReviewSubmissionsSetup();
      setup.ownedWriter.failure = failure;
      const submitter = await setup.submitter();

      await expect(
        submitter.submit(PullReviewSubmissionsSetup.input()),
      ).rejects.toMatchObject(expected);

      expect(setup.records.rows).toMatchObject([
        { status: 'failed', errorCode: expected.code },
      ]);
    },
  );

  it('records authorize again when the person’s grant fails before the write', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedGithub.failure = new GithubAuthorizeAgainError();
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'GITHUB_AUTHORIZE_AGAIN' });
    expect(setup.records.rows).toMatchObject([
      { status: 'failed', errorCode: 'GITHUB_AUTHORIZE_AGAIN' },
    ]);
    expect(setup.ownedWriter.submissions).toEqual([]);
  });
});

describe('ReviewFailureTranslation of guest token failures', () => {
  it('answers a token GitHub rejects with guest token rejected', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    setup.guestWriter.failure = new GuestTokenRejectedError({
      provider: 'github',
    });
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ statusCode: 403, code: 'GUEST_TOKEN_REJECTED' });
    expect(setup.records.rows).toMatchObject([
      { status: 'failed', errorCode: 'GUEST_TOKEN_REJECTED' },
    ]);
    expect(setup.guestTokens.recorded).toEqual([]);
  });

  it('records missing and names the guest token when it lacks the permission', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    setup.guestWriter.failure = new PullRequestReviewForbiddenError({
      repository,
      missingPermission: true,
    });
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'REVIEW_NOT_PERMITTED',
      message:
        "Your guest token for acme-labs can't post reviews. Check it has the repo scope and is authorized for acme-labs single sign-on, then remove it in Settings and add it again.",
    });
    expect(setup.guestTokens.recorded).toEqual([
      { connectionId, access: 'missing' },
    ]);
  });

  it('leaves access unchanged for a refusal without a missing permission', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    setup.guestWriter.failure = new PullRequestReviewForbiddenError({
      repository,
      missingPermission: false,
    });
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'PULL_REQUEST_FORBIDDEN' });
    expect(setup.guestTokens.recorded).toEqual([]);
  });
});

describe('ReviewFailureTranslation when the outcome is unknown', () => {
  const unknowns = [
    {
      label: 'the guest writer losing GitHub',
      guest: true,
      failure: new GuestTokenUnavailableError({ provider: 'github' }),
    },
    {
      label: 'the guest writer failing in another way',
      guest: true,
      failure: new Error('connection reset'),
    },
    {
      label: 'the App writer failing in another way',
      guest: false,
      failure: new Error('502 bad gateway'),
    },
    {
      label: 'a posted review whose answer can not be read',
      guest: false,
      failure: new PullRequestReviewUnreadableError({ repository }),
    },
  ];

  it.each(unknowns)(
    'answers $label with review outcome unknown, after one call',
    async ({ guest, failure }) => {
      const setup = new PullReviewSubmissionsSetup();
      if (guest) {
        setup.useGuestTarget();
      }
      (guest ? setup.guestWriter : setup.ownedWriter).failure = failure;
      const submitter = await setup.submitter();

      await expect(
        submitter.submit(PullReviewSubmissionsSetup.input()),
      ).rejects.toMatchObject({
        statusCode: 503,
        code: 'REVIEW_OUTCOME_UNKNOWN',
        message: expect.stringContaining('may already have your review'),
      });

      expect(setup.records.rows).toMatchObject([
        { status: 'failed', errorCode: 'REVIEW_OUTCOME_UNKNOWN' },
      ]);
      expect(setup.guestTokens.recorded).toEqual([]);
      expect(
        setup.ownedWriter.submissions.length +
          setup.guestWriter.submissions.length,
      ).toBe(1);
    },
  );
});

describe('ReviewFailureTranslation replayed after an unknown outcome', () => {
  it('answers a replay of the unknown outcome with the same error and no call', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedWriter.failure = new Error('socket hang up');
    const submitter = await setup.submitter();
    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'REVIEW_OUTCOME_UNKNOWN' });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'REVIEW_OUTCOME_UNKNOWN',
    });
    expect(setup.ownedWriter.submissions).toHaveLength(1);
  });
});

describe('ReviewFailureTranslation when no writer can be reached', () => {
  it('records unavailable when the App connections are not there', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedGithubAvailable = false;
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'PULL_REQUEST_UNAVAILABLE',
    });
    expect(setup.records.rows).toMatchObject([
      { status: 'failed', errorCode: 'PULL_REQUEST_UNAVAILABLE' },
    ]);
  });

  it('records unavailable when GitHub offers no App review writer', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter({ owned: false });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'PULL_REQUEST_UNAVAILABLE' });
    expect(setup.records.rows).toMatchObject([{ status: 'failed' }]);
  });

  it('records unavailable when GitHub offers no guest review writer', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    const submitter = await setup.submitter({ guest: false });

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'PULL_REQUEST_UNAVAILABLE' });
    expect(setup.records.rows).toMatchObject([
      { status: 'failed', errorCode: 'PULL_REQUEST_UNAVAILABLE' },
    ]);
  });

  it('records guest token unreadable when the stored token no longer opens', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    setup.guestTokens.tokens.delete(connectionId);
    setup.guestTokens.unopenable.add(connectionId);
    setup.linkedLogin = 'ada-example';
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'GUEST_TOKEN_UNREADABLE',
    });
    expect(setup.records.rows).toMatchObject([
      { status: 'failed', errorCode: 'GUEST_TOKEN_UNREADABLE' },
    ]);
    expect(setup.guestTokens.recorded).toEqual([]);
  });
});
