import type { FailingCheckSet } from '#lib/github-feed/ci-types.ts';
import type { PullDetails } from '#lib/api/pull-details/pull-details-contracts.ts';
import type { ObjectiveProgressView } from '#lib/objectives/objective-rows.ts';
import type {
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
} from '#lib/api/github-feed-contracts.ts';

/** A pull request from the stored feed, with the list it came from. Only the person's own pull requests carry named failing checks. */
export type FoundPull =
  | { source: 'mine'; pull: GithubFeedMyPullRequest }
  | { source: 'review' | 'merged'; pull: GithubFeedPullRequest };

/** What the pull request page got: the pull request, or `failed` when Mission Control didn't send the feed. */
export type PullViewState =
  { status: 'loaded'; found: FoundPull } | { status: 'failed' };

/** What the live read of the conversation gave: the details, or `failed` with the message to show. Stored facts render either way. */
export type PullLiveState =
  | { status: 'loaded'; details: PullDetails }
  | { status: 'failed'; message: string };

/** Where a review request sits in the review queue, and why. */
export interface PullPlacement {
  group: string;
  reason: string | null;
}

/** How the pull request's checks add up. */
export interface PullChecksSummary {
  headline: string;
  counts: { label: string; value: number }[];
  /** What the failing-checks button opens. `null` unless an open pull request has failing checks. */
  failing: FailingCheckSet | null;
}

/** One entry of the conversation: an issue comment, or a submitted review. */
export interface ConversationEntry {
  kind: 'comment' | 'review';
  key: string;
  author: { name: string; avatarUrl: string | null };
  /** Such as “Approved”. `null` for a comment. */
  stateLabel: string | null;
  tone: 'ok' | 'warn' | 'neutral';
  body: string;
  at: Date | null;
  /** Such as “2 hours ago”. `null` when GitHub gave no time. */
  when: string | null;
  url: string;
}

/** The conversation as the page shows it. */
export interface PullConversationSummary {
  entries: ConversationEntry[];
  truncated: boolean;
}

/** An epic or initiative a closing issue belongs to, as Home's Since yesterday words it. */
export interface LinkedObjective {
  title: string;
  href: string;
  progress: ObjectiveProgressView | null;
}

/** An issue the pull request closes, and the epic and initiative that own it when Dash knows them. */
export interface LinkedTicket {
  key: string;
  /** Where it lives, such as “acme-labs/api #12”. */
  reference: string;
  /** `null` when only the stored feed named the issue, which carries no title. */
  title: string | null;
  url: string;
  epic: LinkedObjective | null;
  initiative: LinkedObjective | null;
}

/** An issue a pull request closes, before Dash looks for its epic. */
export interface ClosingIssue {
  repository: string;
  number: number;
  title: string | null;
  url: string;
}

/** A requested or actual reviewer. */
export interface PullReviewer {
  name: string;
  kind: 'person' | 'team';
  /** `null` while the review is still only asked for. */
  stateLabel: string | null;
  tone: 'ok' | 'warn' | 'neutral';
  bot: boolean;
}
