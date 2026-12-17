import { type RunningMission } from '#src/services/running-mission/running-mission.js';

/** What looking for one session's marker in one folder found. */
export type MarkerLookup =
  | { outcome: 'absent' }
  | { outcome: 'found'; mission: RunningMission }
  | { outcome: 'unreadable'; cause: unknown };
