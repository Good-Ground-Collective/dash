import { missionScopeKeySchema } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

type NotesScope = z.infer<typeof missionScopeKeySchema>;

/** The notes event on Mission Control's `/events`: the notes of an epic or initiative changed. */
export class NotesLiveEvents {
  static readonly CHANGED: LiveEventDefinition<NotesScope> = {
    name: 'mission.notes-changed',
    schema: missionScopeKeySchema,
  };

  /**
   * The event for the one scope the page's notes are filed under. `scope` is asked when an event
   * arrives, so it follows the notes the page shows now. While it answers `null`, the page has no
   * notes to match, and a change anywhere counts so a failed read gets another try.
   */
  static changedIn(
    scope: () => NotesScope | null,
  ): LiveEventDefinition<NotesScope> {
    return {
      name: NotesLiveEvents.CHANGED.name,
      schema: missionScopeKeySchema.refine((changed) => {
        const own = scope();
        return (
          own === null ||
          (own.repository === changed.repository &&
            own.kind === changed.kind &&
            own.id === changed.id)
        );
      }),
    };
  }
}
