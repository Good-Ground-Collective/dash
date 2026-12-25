import type {
  MissionAction,
  MissionReasonCode,
  missionBuckets,
} from '@good-ground-collective/agentic-communication-standards';
import type { AgentTone } from '#lib/agents/agent-wording.ts';
import type { ChipTone } from '#lib/objectives/chip-tones.ts';
import type {
  MissionEpicState,
  MissionTicketState,
} from '#lib/objectives/mission/mission-rows.ts';
import { QualifiedIssueId } from '#lib/objectives/mission/qualified-issue-id.ts';

export type MissionBucketKey = (typeof missionBuckets)[number];

export const missionStates = ['running', 'waiting', 'complete'] as const;

export type MissionState = (typeof missionStates)[number];

/** A run's status as the header shows it: a mission state, or `silent` once the run has stopped reporting. */
export type MissionHealthStatus = MissionState | 'silent';

/** Where a request to stop the mission stands: none made, asked for, written to the session's inbox, or given up on after waiting too long. */
export type MissionStopState = 'none' | 'requested' | 'delivered' | 'expired';

/** Where a mission started from Dash stands, from its task's state and control requests. */
export type MissionChatStanding =
  | 'starting'
  | 'running'
  | 'waiting'
  | 'paused'
  | 'pausing'
  | 'stopping'
  | 'resumable'
  | 'done'
  | 'failed'
  | 'cancelled';

export type MissionWaveStanding = 'done' | 'now' | 'blocked';

const bucketLabels = {
  startable: 'Startable',
  inFlight: 'In flight',
  mergeable: 'Mergeable',
  awaitingHuman: 'Waiting on you',
  blocked: 'Blocked',
  done: 'Done',
} satisfies Record<MissionBucketKey, string>;

const bucketTones = {
  startable: 'muted',
  inFlight: 'muted',
  mergeable: 'ok',
  awaitingHuman: 'warn',
  blocked: 'muted',
  done: 'ok',
} satisfies Record<MissionBucketKey, AgentTone>;

const healthLabels = {
  running: 'Running',
  waiting: 'Waiting on you',
  complete: 'Complete',
  silent: 'Stopped reporting',
} satisfies Record<MissionHealthStatus, string>;

const healthTones = {
  running: 'ok',
  waiting: 'warn',
  complete: 'ok',
  silent: 'bad',
} satisfies Record<MissionHealthStatus, AgentTone>;

const stopLabels = {
  none: 'Stop mission',
  requested: 'Stop requested',
  delivered: 'Stop delivered',
  expired: 'Stop expired',
} satisfies Record<MissionStopState, string>;

const chatLabels = {
  starting: 'Starting',
  running: 'Running',
  waiting: 'Waiting on you',
  paused: 'Paused',
  pausing: 'Pausing',
  stopping: 'Stopping',
  resumable: 'Resumable',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
} satisfies Record<MissionChatStanding, string>;

const chatTones = {
  starting: 'muted',
  running: 'ok',
  waiting: 'warn',
  paused: 'warn',
  pausing: 'warn',
  stopping: 'warn',
  resumable: 'muted',
  done: 'ok',
  failed: 'bad',
  cancelled: 'muted',
} satisfies Record<MissionChatStanding, AgentTone>;

const standingLabels = {
  done: 'Done',
  now: 'Now',
  blocked: 'Blocked',
} satisfies Record<MissionWaveStanding, string>;

const epicStateLabels = {
  done: 'Done',
  now: 'Now',
  next: 'Next',
  later: 'Later',
} satisfies Record<MissionEpicState, string>;

const epicStateTones = {
  done: 'neutral',
  now: 'warn',
  next: 'hint',
  later: 'hint',
} satisfies Record<MissionEpicState, ChipTone>;

const actionLabels = {
  start: 'Start',
  merge: 'Merge',
  remediate: 'Fix',
  close: 'Close',
  wait: 'Wait for',
  human: 'Ask you about',
} satisfies Partial<Record<MissionAction, string>>;

const actionWords = new Map<string, string>(Object.entries(actionLabels));

const reasonLabels = {
  'policy-never': 'Never merged by policy',
  'not-open': 'Pull request not open',
  draft: 'Still a draft',
  'hold-label': 'Held by a label',
  'no-reviewer-verdict': 'No reviewer verdict yet',
  'verdict-not-approved': 'Review not approved',
  'verdict-stale': 'Review is out of date',
  'checks-pending': 'Checks still running',
  'checks-failed': 'Checks failing',
  'checks-truncated': 'Checks list cut short',
  'unresolved-threads': 'Open review threads',
  conflicting: 'Merge conflicts',
  'merge-state-unknown': 'Merge state unknown',
  'merge-state-blocked': 'GitHub blocks the merge',
  behind: 'Behind the base branch',
  'policy-ready': 'Approved and green',
  'ready-to-start': 'Ready to start',
  'ticket-done': 'Ticket is done',
  'no-open-pr': 'No open pull request',
  'in-review-without-pr': 'In review without a pull request',
  'external-blocker': 'Blocked outside this epic',
  'epic-not-in-flight': 'Epic not in flight',
  'waiting-on-blocker': 'Waiting on another ticket',
  'merged-pending-close': 'Merged, ticket still open',
  'outdated-threads': 'Outdated review threads',
  'reviewer-usage-limit': 'Review bot usage limit',
  'other-repository': 'Lives in another repository',
  'closed-with-stale-status': 'Closed, status label out of date',
  'epic-complete': 'Every ticket done, epic still open',
  'wip-limit': 'Held back by the ticket limit',
  'repository-unset': 'No repository set for the ticket',
  'repository-no-clone': 'No local clone of the repository',
  'repository-ambiguous-clone': 'More than one local clone of the repository',
} satisfies Record<MissionReasonCode, string>;

const waitingReasonLabels = new Map<string, string>([
  ['verdict-not-approved', 'Approve the merge'],
]);

const ticketStateLabels = {
  building: 'Building',
  inReview: 'In review',
  blocked: 'Waiting on a dependency',
  ready: 'Ready to start',
  awaitingYou: 'Waiting on you',
  done: 'Done',
} satisfies Record<MissionTicketState, string>;

const reasonWords = new Map<string, string>(Object.entries(reasonLabels));

/** The words the Mission panel uses for what flight-rules reports. */
export class MissionWording {
  static bucketLabel(key: MissionBucketKey): string {
    return bucketLabels[key];
  }

  static bucketTone(key: MissionBucketKey): AgentTone {
    return bucketTones[key];
  }

  static healthLabel(status: MissionHealthStatus): string {
    return healthLabels[status];
  }

  static healthTone(status: MissionHealthStatus): AgentTone {
    return healthTones[status];
  }

  /** The button's words for `none`, and the status once a stop was asked for. “Stop expired” is a status, and the button is offered again. Never “Stopped”: Dash asks, and the orchestrator stops by itself. */
  static stopLabel(state: MissionStopState): string {
    return stopLabels[state];
  }

  static chatLabel(standing: MissionChatStanding): string {
    return chatLabels[standing];
  }

  static chatTone(standing: MissionChatStanding): AgentTone {
    return chatTones[standing];
  }

  static standingLabel(standing: MissionWaveStanding): string {
    return standingLabels[standing];
  }

  static epicStateLabel(state: MissionEpicState): string {
    return epicStateLabels[state];
  }

  static epicStateTone(state: MissionEpicState): ChipTone {
    return epicStateTones[state];
  }

  /** The verb an agent action reads as, as a sentence's start: “Merge”, “Fix”, “Start”. */
  static actionLabel(action: string): string {
    return actionWords.get(action) ?? action;
  }

  /** A reason code in short words; a code flight-rules has not documented shows as itself. */
  static reason(code: string): string {
    return reasonWords.get(code) ?? code;
  }

  /** A reason a ticket waits on you, in the words that say what to do; a usage limit adds its detail, which flight-rules writes as `resets <time>`. */
  static waitingReason(reason: { code: string; detail: string }): string {
    const word =
      waitingReasonLabels.get(reason.code) ??
      MissionWording.reason(reason.code);
    const detail = reason.detail.trim();
    return reason.code === 'reviewer-usage-limit' && detail !== ''
      ? `${word}, ${detail}`
      : word;
  }

  static ticketStateLabel(state: MissionTicketState): string {
    return ticketStateLabels[state];
  }

  /** “#412” for a pull request, a numeric ticket id or an `owner/repo#n` id in the mission's own repository, “repo#412” for an `owner/repo#n` id in another one; a Jira key stays as it is. */
  static reference(
    id: string | number,
    repository: string | null = null,
  ): string {
    const text = String(id);
    const issue = QualifiedIssueId.parse(text);
    if (issue !== null) {
      return QualifiedIssueId.isIn(text, repository)
        ? `#${issue.number}`
        : `${issue.repository}#${issue.number}`;
    }
    return /^\d+$/u.test(text) ? `#${text}` : text;
  }

  /** The first eight characters of a session id. */
  static shortSession(sessionId: string): string {
    return sessionId.slice(0, 8);
  }

  /** “Draft”, “Merged” or “Closed” for a pull request that is not plainly open. */
  static pullState(pull: { state: string; isDraft: boolean }): string | null {
    const state = pull.state.toLowerCase();
    if (state === 'merged') return 'Merged';
    if (state === 'closed') return 'Closed';
    return pull.isDraft ? 'Draft' : null;
  }
}
