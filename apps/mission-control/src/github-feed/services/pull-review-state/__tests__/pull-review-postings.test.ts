import { describe, expect, it, vi } from 'vitest';

import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { PullReviewStateSetup } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const adaAsks = {
  workspaceId: foundingWorkspaceId,
  userId: adaId,
  id: 'PR_7',
};

describe('PullReviewPostings for a person with no linked GitHub login', () => {
  it.each([
    ['an owned connection', PullReviewStateSetup.owned()],
    ['their own guest connection', PullReviewStateSetup.guest()],
    [
      'another person’s guest connection',
      PullReviewStateSetup.guest({ connectedBy: graceId }),
    ],
  ])('blocks every action through %s', async (_name, target) => {
    const setup = new PullReviewStateSetup();
    setup.target = target;
    setup.addGuestToken();
    setup.grants.grant = null;
    const open = vi.spyOn(setup.guestTokens, 'open');

    const state = await (
      await setup.reader({ linkedLogin: null })
    ).read(adaAsks);

    expect(state.postsAs).toBeNull();
    for (const action of Object.values(state.actions)) {
      expect(action.reason).toEqual({
        code: 'github-login-not-linked',
        message: 'No GitHub account linked.',
      });
    }
    expect(open).not.toHaveBeenCalled();
  });

  it('still says first that a merged pull request is not open', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.owned({ state: 'merged' });

    const { actions } = await (
      await setup.reader({ linkedLogin: null })
    ).read(adaAsks);

    expect(actions.comment.reason?.code).toBe('not-open');
  });
});

describe('PullReviewPostings for a guest token of another login', () => {
  it('blocks every action, naming both logins', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest();
    setup.addGuestToken();

    const state = await (
      await setup.reader({ linkedLogin: 'ada-work' })
    ).read(adaAsks);

    expect(state.postsAs).toBeNull();
    for (const action of Object.values(state.actions)) {
      expect(action.reason).toEqual({
        code: 'guest-token-login-mismatch',
        message:
          'The token for acme-labs posts as @ada-example, not @ada-work.',
      });
    }
  });

  it('allows a token whose login differs from the linked one only in case', async () => {
    const setup = new PullReviewStateSetup();
    setup.target = PullReviewStateSetup.guest();
    setup.addGuestToken();

    const state = await (
      await setup.reader({ linkedLogin: 'Ada-Example' })
    ).read(adaAsks);

    expect(state.postsAs).toBe('ada-example');
    expect(state.actions.approve).toEqual({ allowed: true, reason: null });
  });
});
