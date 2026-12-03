import { describe, expect, it } from 'vitest';

import { githubGuestPullSchema } from '#src/contracts/github-guest/github-guest-response.ts';
import { GuestGithubPayloads } from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';

describe('githubGuestPullSchema author', () => {
  const read = (props: { author: string; authorType?: string }) =>
    githubGuestPullSchema
      .parse(GuestGithubPayloads.pull({ nodeId: 'PR_1', number: 1, ...props }))
      .pullRequest({
        checks: null,
        checksUnreadable: false,
        latestReviews: [],
      });

  it('marks an author whose user type is Bot', () => {
    expect(read({ author: 'bumpbot', authorType: 'Bot' })).toMatchObject({
      author: 'bumpbot',
      authorIsBot: true,
    });
  });

  it('marks an author whose login ends in [bot] even without a type', () => {
    expect(read({ author: 'bumpbot[bot]' })).toMatchObject({
      authorIsBot: true,
    });
  });

  it('does not mark a person', () => {
    expect(read({ author: 'grace', authorType: 'User' })).toMatchObject({
      authorIsBot: false,
    });
    expect(read({ author: 'grace' })).toMatchObject({ authorIsBot: false });
  });
});
