import type { MissionScopeKeyValue } from '@good-ground-collective/agentic-communication-standards';

import type { MissionMemoryCopy } from '#src/services/mission-memory/mission-memory-copy.js';

/**
 * What a session's mission notes came to: no mission, no bench daemon, no copy yet, or the
 * copy.
 */
export type MissionNotesLookup =
  | { status: 'no-mission' }
  | { status: 'no-bench' }
  | { status: 'not-fetched-yet'; scope: MissionScopeKeyValue }
  | { status: 'found'; copy: MissionMemoryCopy };
