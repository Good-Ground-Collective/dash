import type {
  ReviewAction,
  ReviewBlockCode,
} from '#src/github-feed/contracts/pull-reviews/pull-review-state.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import { PullReviewPermissionWording } from '#src/github-feed/services/pull-review-submissions/pull-review-permission-wording.ts';

/** Why a review action is refused, as the review state says it. */
export type ReviewBlock = NonNullable<ReviewAction['reason']>;

/** The refusals whose wording depends on nothing but the repository's owner. The ones about the person's linked login are worded where the logins are known. */
export class PullReviewBlocks {
  private static readonly MESSAGES = {
    'not-open': () => 'Only open pull requests can be reviewed from Dash.',
    'authorize-again': () =>
      'Dash can no longer post as you. Connect GitHub again in Settings.',
    'installation-missing-permission': (owner) =>
      PullReviewPermissionWording.installation(owner),
    'guest-token-missing-permission': (owner) =>
      PullReviewPermissionWording.guestToken(owner),
    'guest-token-unreadable': (owner) =>
      `Dash can no longer read the token you gave for ${owner}. Add it again in Settings.`,
    'guest-token-not-yours': (owner) =>
      PullReviewPermissionWording.guestTokenNotYours(owner),
    'own-pull-request': () =>
      "You can't approve or request changes on your own pull request. You can still comment.",
  } satisfies Record<
    Exclude<
      ReviewBlockCode,
      'github-login-not-linked' | 'guest-token-login-mismatch'
    >,
    (owner: string) => string
  >;

  static of(
    target: ReviewTarget,
    code: keyof typeof PullReviewBlocks.MESSAGES,
  ): ReviewBlock {
    const owner = PullReviewBlocks.ownerOf(target);
    return { code, message: PullReviewBlocks.MESSAGES[code](owner) };
  }

  static ownerOf(target: ReviewTarget): string {
    return target.repository.split('/')[0] ?? target.repository;
  }
}
