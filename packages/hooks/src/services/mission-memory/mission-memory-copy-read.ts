import type { MissionMemoryCopy } from '#src/services/mission-memory/mission-memory-copy.js';

/** The copy, or why there is none: no bench daemon on this machine, or no readable copy for the scope yet. */
export type MissionMemoryCopyRead =
  | { status: 'found'; copy: MissionMemoryCopy }
  | { status: 'unavailable'; reason: 'no-bench' | 'not-fetched-yet' };
