import { missionScopeKeySchema } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

/** Sent to the owner when the notes of an epic or initiative change, so an open Objective page reads them again. */
export const missionNotesChangedEventType = 'mission.notes-changed';

/** The scope key of the epic or initiative whose notes changed. */
export const missionNotesChangedEventSchema = missionScopeKeySchema;

export type MissionNotesChangedEvent = z.infer<
  typeof missionNotesChangedEventSchema
>;
