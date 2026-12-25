import { describe, expect, it, vi } from 'vitest';

import { LinkedGithubAccounts } from '#src/connections/__tests__/support/linked-github-accounts.ts';
import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { FakeGuestTokens } from '#src/github-feed/__tests__/support/guest-github-support.ts';
import {
  connectionId,
  PullReviewStateSetup,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { PullReviewPostings } from '#src/github-feed/services/pull-review-state/pull-review-postings.ts';

/** Postings for Ada, with the given linked login, beside a guest token that posts as `ada-example`. */
class PostingsSetup {
  readonly guestTokens = new FakeGuestTokens();
  readonly postings: PullReviewPostings;

  constructor(linkedLogin: string | null) {
    this.guestTokens.tokens.set(connectionId, {
      organization: 'acme-labs',
      viewerLogin: 'ada-example',
      token: 'synthetic',
    });
    this.postings = new PullReviewPostings({
      linkedAccounts: LinkedGithubAccounts.of(
        linkedLogin === null ? {} : { [adaId]: linkedLogin },
      ),
      guestTokens: this.guestTokens,
    });
  }
}

describe('PullReviewPostings for a person with no linked GitHub login', () => {
  it.each([
    ['an owned connection', PullReviewStateSetup.owned()],
    ['their own guest connection', PullReviewStateSetup.guest()],
    [
      'another person’s guest connection',
      PullReviewStateSetup.guest({ connectedBy: graceId }),
    ],
  ])('rules out posting through %s', async (_name, target) => {
    const { postings, guestTokens } = new PostingsSetup(null);
    const open = vi.spyOn(guestTokens, 'open');

    const posting = await postings.of({ target, userId: adaId });

    expect(posting).toEqual({
      postsAs: null,
      guestAccess: null,
      loginBlock: {
        code: 'github-login-not-linked',
        message: 'No GitHub account linked.',
      },
    });
    expect(open).not.toHaveBeenCalled();
  });
});

describe('PullReviewPostings for a guest token', () => {
  it('rules out a token of another login, naming both logins', async () => {
    const { postings } = new PostingsSetup('ada-work');

    const posting = await postings.of({
      target: PullReviewStateSetup.guest(),
      userId: adaId,
    });

    expect(posting).toEqual({
      postsAs: null,
      guestAccess: null,
      loginBlock: {
        code: 'guest-token-login-mismatch',
        message:
          'The token for acme-labs posts as @ada-example, not @ada-work.',
      },
    });
  });

  it('posts as the token’s login when the linked one differs only in case', async () => {
    const { postings } = new PostingsSetup('Ada-Example');

    const posting = await postings.of({
      target: PullReviewStateSetup.guest(),
      userId: adaId,
    });

    expect(posting).toMatchObject({
      postsAs: 'ada-example',
      loginBlock: null,
    });
  });
});
