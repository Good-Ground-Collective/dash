import { missionScopeKeySchema } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

/** Sent to the workspace when the notes of an epic or initiative change, and to a reader who marks them seen, so an open Objective page reads them again. */
export const missionNotesChangedEventType = 'mission.notes-changed';

/** The scope key of the epic or initiative whose notes changed. */
export const missionNotesChangedEventSchema = missionScopeKeySchema;

export type MissionNotesChangedEvent = z.infer<
  typeof missionNotesChangedEventSchema
>;
