import { missionMemory } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

const memoryParts = missionMemory.schema['shape'];

/** One note of the `mission-memory` contract, whichever of the four kinds it is. */
export const missionMemoryNoteSchema = memoryParts.notes.element;

export type MissionMemoryNote = z.infer<typeof missionMemoryNoteSchema>;
