import type { FailingCheckSet } from '#lib/github-feed/ci-types.ts';
import type { PullDetails } from '#lib/api/pull-details/pull-details-contracts.ts';
import type { PullReviewStateData as ReviewStateContract } from '#lib/api/pull-reviews/pull-review-contracts.ts';
import type { ReviewPicksReport } from '#lib/api/review-picks/review-picks-contracts.ts';
import type { ObjectiveProgressView } from '#lib/objectives/objective-rows.ts';
import type {
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
} from '#lib/api/github-feed-contracts.ts';

/** What Mission Control says about reviewing a pull request: who a review posts as, the head it carries and which actions are allowed. */
export type PullReviewStateData = ReviewStateContract;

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

/** What the read of the lines picked for the pull request gave: the report, or `failed` with the quiet notice to show. */
export type PullPicksState =
  | { status: 'loaded'; report: ReviewPicksReport }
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

/** What the author wrote in the pull request, as the page shows it. */
export interface PullDescription {
  pullId: string;
  /** GitHub's rendering of the description, already sanitized by the server that loaded it. Empty when the author wrote nothing. */
  bodyHtml: string;
}

/** One entry of the conversation: an issue comment, or a submitted review. */
export interface ConversationEntry {
  kind: 'comment' | 'review';
  key: string;
  author: { name: string; avatarUrl: string | null };
  /** Such as “Approved”. `null` for a comment. */
  stateLabel: string | null;
  tone: 'ok' | 'warn' | 'neutral';
  /** GitHub's rendering of the body, already sanitized by the server that loaded it. Empty when GitHub shows nothing, such as for a hidden marker. */
  bodyHtml: string;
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

/** An epic or initiative a closing issue belongs to, worded as an objectives row words it. */
export interface LinkedObjective {
  title: string;
  href: string;
  progress: ObjectiveProgressView | null;
  /** The tracker the objective links out to, such as “GitHub”. */
  sourceLabel: string;
}

/** One level of the objectives a closing issue sits under. */
export interface TicketPlacement {
  kind: 'epic' | 'initiative';
  /** Such as “Epic”. */
  label: string;
  objective: LinkedObjective;
}

/** An issue the pull request closes, and the epic and initiative that own it when Dash knows them. */
export interface LinkedTicket {
  key: string;
  /** Where it lives, such as “acme-labs/api #12”. */
  reference: string;
  /** `null` when only the stored feed named the issue, which carries no title. */
  title: string | null;
  url: string;
  /** The epic, then its initiative. Empty when Dash does not place the issue. */
  placements: TicketPlacement[];
}

/** A ticket the pull request's title or description names, linked through the connection's ticket link rules. */
export interface MentionedTicket {
  key: string;
  /** The key and the host it opens, such as “ABC-7 · example.atlassian.net”. */
  label: string;
  url: string;
}

/** The tickets a pull request names, and whether the connection has any ticket link rules to find them with. */
export interface MentionedTickets {
  links: MentionedTicket[];
  /** True only when the live read answered and the connection has no rules, which is when the panel points to setting them up. */
  offerRules: boolean;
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
