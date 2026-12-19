import { missionScopeKeySchema } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The notes event on Mission Control's `/events`: the notes of an epic or initiative changed. */
export class NotesLiveEvents {
  static readonly CHANGED: LiveEventDefinition<
    z.infer<typeof missionScopeKeySchema>
  > = {
    name: 'mission.notes-changed',
    schema: missionScopeKeySchema,
  };
}
