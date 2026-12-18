/** What a mission runs over. */
export const missionScopeKinds = ['epic', 'initiative'] as const;

/**
 * The actions flight-rules reports today. `none` means nothing is left for an agent to do.
 * The wire accepts any other action too, so a flight-rules release that adds one does not
 * make a reader drop the snapshot; a reader treats an action it does not list as not actionable.
 */
export const missionActions = [
  'start',
  'merge',
  'remediate',
  'close',
  'wait',
  'human',
  'none',
] as const;

/** The actions an agent carries out by itself; `next` lists only these. */
export const missionAgentActions = [
  'start',
  'merge',
  'remediate',
  'close',
] as const;

/** A ticket's status, normalized across GitHub and Jira. */
export const missionTicketStatuses = [
  'todo',
  'in-progress',
  'in-review',
  'done',
] as const;

/** The six buckets a status sorts its items into; every ticket is in exactly one. */
export const missionBuckets = [
  'startable',
  'inFlight',
  'mergeable',
  'awaitingHuman',
  'blocked',
  'done',
] as const;

/** The states of a pull request a status reports. */
export const missionPullStates = ['open', 'merged', 'closed'] as const;

/** Why `next` leaves an item out: a holding settled entry, or a ticket outside the go-ahead subset. */
export const missionExclusions = ['settled', 'subset'] as const;

/** The reasons a merge policy gives for holding a pull request back. */
export const missionMergeBlockerCodes = [
  'policy-never',
  'not-open',
  'draft',
  'hold-label',
  'no-reviewer-verdict',
  'verdict-not-approved',
  'verdict-stale',
  'reviewer-usage-limit',
  'checks-pending',
  'checks-failed',
  'checks-truncated',
  'unresolved-threads',
  'outdated-threads',
  'conflicting',
  'merge-state-unknown',
  'merge-state-blocked',
  'behind',
] as const;

/**
 * Every reason code flight-rules reports today: the merge blockers and the reasons a ticket
 * is ready, waiting or done. The wire accepts other codes, so a new one is not dropped.
 */
export const missionReasonCodes = [
  ...missionMergeBlockerCodes,
  'policy-ready',
  'ready-to-start',
  'ticket-done',
  'no-open-pr',
  'in-review-without-pr',
  'external-blocker',
  'epic-not-in-flight',
  'waiting-on-blocker',
  'merged-pending-close',
  'wip-limit',
  'closed-with-stale-status',
  'epic-complete',
  'other-repository',
  'repository-unset',
  'repository-no-clone',
  'repository-ambiguous-clone',
] as const;

/** The most items one bucket carries; the classifier drops the rest and warns. */
export const missionBucketLimit = 200;

/** The longest ticket or epic id, in characters: room for a qualified `owner/repo#n`. */
export const missionIdLimit = 200;

/** The longest action, in characters. */
export const missionActionLimit = 64;

/** The most actions `next` lists on the wire. */
export const missionNextLimit = 20;

/** The longest reason code, in characters. */
export const missionReasonCodeLength = 64;

/** The most reasons one item carries. */
export const missionReasonLimit = 8;

/** The longest reason detail, in characters. */
export const missionDetailLimit = 200;

/** The most warnings a status carries. */
export const missionWarningLimit = 50;

/** The longest warning, in characters. */
export const missionWarningLength = 500;

/** The most dependency cycles a status lists. */
export const missionCycleLimit = 50;

/** The highest wave an item reports. */
export const missionWaveLimit = 1000;

/** The longest ticket or scope title, in characters. */
export const missionTitleLimit = 500;

/** The longest cross-epic edge justification, in characters. */
export const missionJustificationLength = 1000;

/** The most review logins a go-ahead trusts. */
export const missionTrustedLoginLimit = 50;

/** The longest review login, in characters. */
export const missionTrustedLoginLength = 100;

/** The most tickets a go-ahead's subset names. */
export const missionSubsetLimit = 200;

/** The most settled items a run keeps. */
export const missionSettledLimit = 200;

/** The longest settle reason, in characters. */
export const missionSettleReasonLength = 500;

/** The longest repository a ticket or base names, as `owner/repo`, in characters. */
export const missionRepositoryLength = 256;

/** The longest repository signals or policy mode the reader accepts. */
export const missionRepositoryFieldLength = 32;

/** The most repositories a go-ahead names a base branch for. */
export const missionBaseLimit = 50;

/** The most repositories a status lists. */
export const missionRepositoryLimit = 100;

/** The longest repository name in a status's repositories list, as flight-rules bounds it. */
export const missionRepositoryEntryLength = 200;

/** The longest local clone path, in characters. */
export const missionClonePathLength = 4096;

/** Where a repository's pull requests and merge policy were read from, and whether that worked. */
export const missionRepositorySignals = [
  'available',
  'unconfigured',
  'failed',
  'unread',
] as const;

/** The merge policy modes a repository's policy file sets. */
export const missionPolicyModes = ['never', 'when-ready'] as const;

/** The most characters one mission note's text fields hold together, counted in code units, the way JavaScript counts a string's length. */
export const missionNoteTextLimit = 500;

/** The most observations Mission Control keeps for one ticket. */
export const missionObservationsPerTicket = 3;

/** The kinds of area a problem note names today. The wire accepts any other area up to `missionProblemAreaLength`. */
export const missionProblemAreas = [
  'harness',
  'prompt',
  'tooling',
  'code',
] as const;

/** The longest problem area, in characters. */
export const missionProblemAreaLength = 64;

/** The longest ticket a note names, in characters. */
export const missionNoteTicketLength = 512;

/** The kinds of mission note, each its own message kind as `mission.<kind>`. */
export const missionNoteKinds = [
  'decision',
  'problem',
  'observation',
  'handoff',
] as const;
