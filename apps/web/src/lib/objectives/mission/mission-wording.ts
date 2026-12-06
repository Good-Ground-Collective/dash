import type { AgentTone } from '#lib/agents/agent-wording.ts';

export type MissionBucketKey =
  'startable' | 'inFlight' | 'mergeable' | 'awaitingHuman' | 'blocked' | 'done';

export type MissionState = 'running' | 'waiting' | 'complete';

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

const stateLabels = {
  running: 'Running',
  waiting: 'Waiting on you',
  complete: 'Complete',
} satisfies Record<MissionState, string>;

const stateTones = {
  running: 'ok',
  waiting: 'warn',
  complete: 'ok',
} satisfies Record<MissionState, AgentTone>;

const standingLabels = {
  done: 'Done',
  now: 'Now',
  blocked: 'Blocked',
} satisfies Record<MissionWaveStanding, string>;

const actionLabels = new Map([
  ['start', 'Start'],
  ['merge', 'Merge'],
  ['remediate', 'Fix'],
  ['close', 'Close'],
  ['wait', 'Wait for'],
  ['human', 'Ask you about'],
]);

const reasonWords = new Map([
  ['deps-done', 'Nothing blocks it'],
  ['policy-ready', 'Approved and green'],
  ['checks-failing', 'Checks failing'],
  ['needs-decision', 'Needs your decision'],
  ['blocked-by', 'Blocked by another ticket'],
]);

/** The words the Mission panel uses for what flight-rules reports. */
export class MissionWording {
  static bucketLabel(key: MissionBucketKey): string {
    return bucketLabels[key];
  }

  static bucketTone(key: MissionBucketKey): AgentTone {
    return bucketTones[key];
  }

  static stateLabel(state: MissionState): string {
    return stateLabels[state];
  }

  static stateTone(state: MissionState): AgentTone {
    return stateTones[state];
  }

  static standingLabel(standing: MissionWaveStanding): string {
    return standingLabels[standing];
  }

  /** The verb an agent action reads as, as a sentence's start: “Merge”, “Fix”, “Start”. */
  static actionLabel(action: string): string {
    return actionLabels.get(action) ?? action;
  }

  /** A reason code in short words; a code flight-rules has not documented shows as itself. */
  static reason(code: string): string {
    return reasonWords.get(code) ?? code;
  }

  /** “#412” for a pull request or a numeric ticket id; a Jira key stays as it is. */
  static reference(id: string | number): string {
    const text = String(id);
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
