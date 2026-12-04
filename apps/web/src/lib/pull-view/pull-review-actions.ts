import { z } from 'zod';
import type { PullReviewEvent } from '#lib/api/pull-reviews/pull-review-contracts.ts';
import type { PullReviewStateData } from '#lib/pull-view/pull-view-types.ts';
import type { PullView } from '#lib/pull-view/pull-view.ts';

export type PullReviewKind = 'approve' | 'request-changes' | 'comment';

/** One button of the review menu. `reason` says why it is disabled, and is `null` when it is enabled. */
export interface PullReviewAction {
  kind: PullReviewKind;
  event: PullReviewEvent;
  label: string;
  /** Such as “Approve acme-labs/api #405?”. */
  confirmTitle: string;
  enabled: boolean;
  reason: string | null;
  bodyRequired: boolean;
}

const unknownStateReason =
  'Dash couldn’t check whether you can review this pull request. Open it in GitHub to review.';

/** What the person is told when the head they reviewed is no longer the pull request's head. */
export const staleHeadReason =
  'This pull request has new commits Dash hasn’t loaded yet. Reload to review the latest.';

const actionCopy = [
  {
    kind: 'approve',
    event: 'APPROVE',
    label: 'Approve',
    confirmVerb: 'Approve',
    stateKey: 'approve',
    bodyRequired: false,
  },
  {
    kind: 'request-changes',
    event: 'REQUEST_CHANGES',
    label: 'Request changes',
    confirmVerb: 'Request changes on',
    stateKey: 'requestChanges',
    bodyRequired: true,
  },
  {
    kind: 'comment',
    event: 'COMMENT',
    label: 'Comment',
    confirmVerb: 'Comment on',
    stateKey: 'comment',
    bodyRequired: true,
  },
] as const;

const reviewActionsPropsSchema = z.object({
  view: z.custom<PullView>(),
  review: z
    .custom<PullReviewStateData>()
    .nullable()
    .describe(
      'Null when Mission Control could not say whether the person may review.',
    ),
});

export type PullReviewActionsProps = z.input<typeof reviewActionsPropsSchema>;

/** The review menu of a pull request: which of Approve, Request changes and Comment the person can use now, why not when they can't, and what each asks to confirm. */
export class PullReviewActions {
  private readonly view: PullView;
  private readonly review: PullReviewStateData | null;

  constructor(props: PullReviewActionsProps) {
    const valid = reviewActionsPropsSchema.parse(props);
    this.view = valid.view;
    this.review = valid.review;
  }

  /** Every action is disabled when the review state is unknown, or was read for a different head than the page shows. */
  get actions(): PullReviewAction[] {
    return actionCopy.map((copy) => {
      const reason = this.reasonFor(copy.stateKey);
      return {
        kind: copy.kind,
        event: copy.event,
        label: copy.label,
        confirmTitle: `${copy.confirmVerb} ${this.view.context}?`,
        enabled: reason === null,
        reason,
        bodyRequired: copy.bodyRequired,
      };
    });
  }

  /** Such as “Posts as @ada-example”. `null` when Mission Control does not know the login. */
  get postsAs(): string | null {
    const login = this.review?.postsAs ?? null;
    return login === null
      ? null
      : `Posts as @${login}. GitHub shows it as yours, with no Dash badge.`;
  }

  /** The action of `kind`. */
  action(kind: PullReviewKind): PullReviewAction {
    const found = this.actions.find((candidate) => candidate.kind === kind);
    if (found === undefined) {
      throw new TypeError(`The review menu has no ${kind} action.`);
    }
    return found;
  }

  private reasonFor(
    stateKey: (typeof actionCopy)[number]['stateKey'],
  ): string | null {
    if (this.review === null) return unknownStateReason;
    if (this.review.headSha !== this.view.headSha) return staleHeadReason;

    const action = this.review.actions[stateKey];
    if (action.allowed) return null;
    return action.reason?.message ?? unknownStateReason;
  }
}
