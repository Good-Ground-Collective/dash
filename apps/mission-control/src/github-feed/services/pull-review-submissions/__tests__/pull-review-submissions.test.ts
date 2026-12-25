import { describe, expect, it } from 'vitest';

import { GithubAuthorizeAgainError } from '#src/connections/errors.ts';
import { postedReview } from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import {
  connectionId,
  reviewHeadSha,
  PullReviewStateSetup,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import {
  PullReviewSubmissionsSetup,
  secondKey,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-submissions-setup.ts';

const repository = 'acme-labs/app';

describe('RecordedPullReviewSubmissions posting as the person', () => {
  it('posts through the App user token as the linked account and records the review', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();

    const result = await submitter.submit(PullReviewSubmissionsSetup.input());

    expect(setup.ownedWriter.submissions).toEqual([
      {
        accessToken: 'synthetic-user-token',
        repository,
        number: 7,
        event: 'APPROVE',
        body: 'Looks good.',
        commitSha: reviewHeadSha,
      },
    ]);
    expect(setup.guestWriter.submissions).toEqual([]);
    expect(result).toEqual({
      connectionId: connectionId,
      connectionKind: 'owned',
      replayed: false,
      submissionId: setup.records.rows[0]?.id,
      event: 'APPROVE',
      state: 'APPROVED',
      url: postedReview.url,
      submittedAt: setup.records.rows[0]?.finishedAt?.toISOString(),
      postedAs: 'Ada-Example',
    });
    expect(setup.records.rows).toMatchObject([
      {
        status: 'submitted',
        postedAs: 'Ada-Example',
        connectionKind: 'owned',
        commitId: reviewHeadSha,
        githubReviewId: '99',
        githubReviewUrl: postedReview.url,
      },
    ]);
  });

  it('writes the pending record before GitHub is called', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    const seen: string[] = [];
    const submit = setup.ownedWriter.submit.bind(setup.ownedWriter);
    setup.ownedWriter.submit = async (submission) => {
      seen.push(...setup.records.rows.map((row) => row.status));
      return submit(submission);
    };

    await submitter.submit(PullReviewSubmissionsSetup.input());

    expect(seen).toEqual(['pending']);
    expect(setup.records.rows[0]?.status).toBe('submitted');
  });
});

describe('RecordedPullReviewSubmissions refusing who or what it does not know', () => {
  it('rejects for a pull request outside the person’s connections', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.target = null;
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'PULL_REQUEST_NOT_FOUND',
    });
    setup.expectNoCallAndNoRecord();
  });

  it('answers a linked person whose grant is gone with authorize again', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.ownedGithub.failure = new GithubAuthorizeAgainError();
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'GITHUB_AUTHORIZE_AGAIN' });
    expect(setup.ownedWriter.submissions).toEqual([]);
  });
});

describe('RecordedPullReviewSubmissions posting with a guest token', () => {
  it('posts through the guest token as the token’s login and records access granted', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    const submitter = await setup.submitter();

    const result = await submitter.submit(PullReviewSubmissionsSetup.input());

    expect(setup.guestWriter.submissions).toEqual([
      {
        connectionId,
        token: 'synthetic-guest-token',
        repository,
        number: 7,
        event: 'APPROVE',
        body: 'Looks good.',
        commitSha: reviewHeadSha,
      },
    ]);
    expect(setup.ownedWriter.submissions).toEqual([]);
    expect(result.postedAs).toBe('guest-login');
    expect(setup.records.rows[0]).toMatchObject({
      status: 'submitted',
      connectionKind: 'guest',
      postedAs: 'guest-login',
    });
    expect(setup.guestTokens.recorded).toEqual([
      { connectionId, access: 'granted' },
    ]);
  });

  it('does not record guest access for an owned post', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();

    await submitter.submit(PullReviewSubmissionsSetup.input());

    expect(setup.guestTokens.recorded).toEqual([]);
  });

  it('refuses a guest connection whose token is not stored, with no record', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.target = PullReviewStateSetup.guest();
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'GUEST_TOKEN_UNREADABLE' });
    setup.expectNoCallAndNoRecord();
  });
});

describe('RecordedPullReviewSubmissions refusing a commit that is no SHA', () => {
  it.each(['sha7', 'G'.repeat(40), 'a'.repeat(39)])(
    'rejects %s before any lookup',
    async (commitId) => {
      const setup = new PullReviewSubmissionsSetup();
      const submitter = await setup.submitter();
      setup.target = null;

      await expect(
        submitter.submit(PullReviewSubmissionsSetup.input({ commitId })),
      ).rejects.toMatchObject({
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ['commitId'] }),
        ]),
      });
      setup.expectNoCallAndNoRecord();
    },
  );
});

describe('RecordedPullReviewSubmissions refusing a stale or closed pull request', () => {
  it('refuses a commit other than the stored head', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(
        PullReviewSubmissionsSetup.input({ commitId: 'a'.repeat(40) }),
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'REVIEW_HEAD_MOVED' });
    setup.expectNoCallAndNoRecord();
  });

  it.each(['merged', 'closed'] as const)(
    'refuses a %s pull request',
    async (state) => {
      const setup = new PullReviewSubmissionsSetup();
      setup.target = PullReviewStateSetup.owned({ state });
      const submitter = await setup.submitter();

      await expect(
        submitter.submit(PullReviewSubmissionsSetup.input()),
      ).rejects.toMatchObject({ statusCode: 422, code: 'REVIEW_NOT_OPEN' });
      setup.expectNoCallAndNoRecord();
    },
  );

  it('refuses a blank body when requesting changes', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(
        PullReviewSubmissionsSetup.input({
          event: 'REQUEST_CHANGES',
          body: ' ',
        }),
      ),
    ).rejects.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['body'] }),
      ]),
    });
    setup.expectNoCallAndNoRecord();
  });
});

describe('RecordedPullReviewSubmissions refusing the person’s own pull request', () => {
  it.each(['APPROVE', 'REQUEST_CHANGES'] as const)(
    'refuses %s, ignoring case',
    async (event) => {
      const setup = new PullReviewSubmissionsSetup();
      setup.target = PullReviewStateSetup.owned({ author: 'ada-EXAMPLE' });
      const submitter = await setup.submitter();

      await expect(
        submitter.submit(
          PullReviewSubmissionsSetup.input({ event, body: 'Text.' }),
        ),
      ).rejects.toMatchObject({
        statusCode: 422,
        code: 'REVIEW_OWN_PULL_REQUEST',
      });
      setup.expectNoCallAndNoRecord();
    },
  );

  it('refuses an own pull request by the guest token’s login', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget({ author: 'guest-login' });
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({ code: 'REVIEW_OWN_PULL_REQUEST' });
    setup.expectNoCallAndNoRecord();
  });

  it('allows a comment', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.target = PullReviewStateSetup.owned({ author: 'ada-example' });
    setup.ownedWriter.review = { ...postedReview, state: 'COMMENTED' };
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(
        PullReviewSubmissionsSetup.input({ event: 'COMMENT', body: 'Hm.' }),
      ),
    ).resolves.toMatchObject({ state: 'COMMENTED' });
  });
});

describe('RecordedPullReviewSubmissions throttling', () => {
  it('refuses the twenty-first review in ten minutes with the wait in the message', async () => {
    const setup = new PullReviewSubmissionsSetup();
    const submitter = await setup.submitter();
    for (let index = 0; index < 20; index += 1) {
      await submitter.submit(
        PullReviewSubmissionsSetup.input({
          idempotencyKey: crypto.randomUUID(),
        }),
      );
    }

    const refusal = submitter.submit(
      PullReviewSubmissionsSetup.input({ idempotencyKey: secondKey }),
    );

    await expect(refusal).rejects.toMatchObject({
      statusCode: 429,
      code: 'REVIEW_THROTTLED',
      message: expect.stringMatching(/\d+ seconds/u),
    });
    expect(setup.ownedWriter.submissions).toHaveLength(20);
    expect(setup.records.rows).toHaveLength(20);
  });
});

describe('RecordedPullReviewSubmissions refusing a login that can’t take the review', () => {
  it.each(['owned', 'guest'] as const)(
    'refuses an unlinked person on an %s connection, before any call or record',
    async (kind) => {
      const setup = new PullReviewSubmissionsSetup();
      if (kind === 'guest') {
        setup.useGuestTarget();
      }
      setup.linkedLogin = null;
      const submitter = await setup.submitter();

      await expect(
        submitter.submit(PullReviewSubmissionsSetup.input()),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'GITHUB_LOGIN_NOT_LINKED',
        message: 'No GitHub account linked.',
      });
      setup.expectNoCallAndNoRecord();
    },
  );

  it('refuses a guest token that posts as another login', async () => {
    const setup = new PullReviewSubmissionsSetup();
    setup.useGuestTarget();
    setup.linkedLogin = 'ada-work';
    const submitter = await setup.submitter();

    await expect(
      submitter.submit(PullReviewSubmissionsSetup.input()),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'REVIEW_TOKEN_LOGIN_MISMATCH',
      message: 'The token for acme-labs posts as @guest-login, not @ada-work.',
    });
    setup.expectNoCallAndNoRecord();
  });
});
