import { z } from 'zod';

import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import { LinkedLogins } from '#src/connections/services/linked-logins/linked-logins.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import { GithubLoginNotLinkedError } from '#src/github-feed/errors.ts';
import {
  PullReviewBlocks,
  type ReviewBlock,
} from '#src/github-feed/services/pull-review-state/pull-review-blocks.ts';
import { PullReviewPermissionWording } from '#src/github-feed/services/pull-review-submissions/pull-review-permission-wording.ts';

/** Who a review would post as, and what the person's linked login or guest token say about posting it. */
export interface ReviewPosting {
  postsAs: string | null;
  guestAccess:
    'not-yours' | 'unreadable' | 'unknown' | 'granted' | 'missing' | null;
  /** Why the person's linked GitHub login rules out posting, or null when it doesn't. */
  loginBlock: ReviewBlock | null;
}

const pullReviewPostingsPropsSchema = z.object({
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
  guestTokens: z
    .custom<Pick<GithubGuestVault, 'open' | 'reviewAccess'>>()
    .nullable()
    .describe('Null leaves guest connections unreadable.'),
});

/**
 * Predicts who a person's review of a pull request would post as. Nobody without a linked
 * GitHub login posts one. An owned connection posts as that login. A guest token is used only
 * by the person who added it, and only when it posts as their linked login.
 */
export class PullReviewPostings {
  private readonly logins: LinkedLogins;
  private readonly guestTokens: Pick<
    GithubGuestVault,
    'open' | 'reviewAccess'
  > | null;

  constructor(props: z.input<typeof pullReviewPostingsPropsSchema>) {
    const valid = pullReviewPostingsPropsSchema.parse(props);
    this.logins = new LinkedLogins(valid);
    this.guestTokens = valid.guestTokens;
  }

  async of(props: {
    target: ReviewTarget;
    userId: string;
  }): Promise<ReviewPosting> {
    const { target, userId } = props;
    const linkedLogin = await this.logins.githubLoginOf({ userId });
    if (linkedLogin === null) {
      return PullReviewPostings.ruledOut({
        code: 'github-login-not-linked',
        message: new GithubLoginNotLinkedError().message,
      });
    }
    if (target.kind === 'owned') {
      return { postsAs: linkedLogin, guestAccess: null, loginBlock: null };
    }

    if (target.connectedBy !== userId) {
      return { postsAs: null, guestAccess: 'not-yours', loginBlock: null };
    }

    return this.guestPostingFor(target, linkedLogin);
  }

  private async guestPostingFor(
    target: ReviewTarget,
    linkedLogin: string,
  ): Promise<ReviewPosting> {
    const unreadable: ReviewPosting = {
      postsAs: null,
      guestAccess: 'unreadable',
      loginBlock: null,
    };
    const props = { connectionId: target.connectionId };

    const access = await this.guestTokens?.reviewAccess(props);
    if (access === null || access === undefined) {
      return unreadable;
    }
    if (access.viewerLogin.toLowerCase() !== linkedLogin.toLowerCase()) {
      return PullReviewPostings.ruledOut({
        code: 'guest-token-login-mismatch',
        message: PullReviewPermissionWording.tokenLoginMismatch({
          owner: PullReviewBlocks.ownerOf(target),
          tokenLogin: access.viewerLogin,
          linkedLogin,
        }),
      });
    }

    const opened = await this.guestTokens?.open(props);
    if (opened === null || opened === undefined) {
      return unreadable;
    }
    return {
      postsAs: opened.viewerLogin,
      guestAccess: access.reviewAccess,
      loginBlock: null,
    };
  }

  private static ruledOut(loginBlock: ReviewBlock): ReviewPosting {
    return { postsAs: null, guestAccess: null, loginBlock };
  }
}
