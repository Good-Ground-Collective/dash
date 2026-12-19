import type { MissionMemory } from '@good-ground-collective/agentic-communication-standards';

/** One note of a mission's recall set: a decision, problem, observation or handoff. */
export type MissionNote = MissionMemory['notes'][number];
