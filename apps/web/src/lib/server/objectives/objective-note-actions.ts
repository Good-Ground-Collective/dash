import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';
import {
  objectiveNoteDeleteFormSchema,
  objectiveNoteEditFormSchema,
} from '#lib/objectives/notes/objective-note-forms.ts';
import type { ObjectiveNoteResult } from '#lib/objectives/notes/objective-note-result.ts';

export const objectiveNoteActionsPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectiveNoteActionsProps = z.input<
  typeof objectiveNoteActionsPropsSchema
>;

export type ObjectiveNoteActionEvent = Pick<
  RequestEvent,
  'fetch' | 'params' | 'request'
>;

type Reply = ObjectiveNoteResult | ActionFailure<ObjectiveNoteResult>;

const refusals = new Map<string, string>([
  ['SIGN_IN_REQUIRED', 'Sign in again to change this note.'],
  ['MISSION_NOTE_NOT_FOUND', 'That note is gone. Reload to see the latest.'],
  [
    'MISSION_NOTE_EDIT_INVALID',
    'Mission Control can’t take those words. Shorten them and try again.',
  ],
]);

/**
 * The Objective page's `?/editNote` and `?/deleteNote` form actions: change or remove one of the
 * objective's notes through Mission Control, from the web server.
 */
export interface ObjectiveNoteActions {
  readonly editNote: (event: ObjectiveNoteActionEvent) => Promise<Reply>;
  readonly deleteNote: (event: ObjectiveNoteActionEvent) => Promise<Reply>;
}

export class MissionControlObjectiveNoteActions implements ObjectiveNoteActions {
  private readonly apiBaseUrl: string;

  constructor(props: ObjectiveNoteActionsProps) {
    this.apiBaseUrl = objectiveNoteActionsPropsSchema.parse(props).apiBaseUrl;
  }

  readonly editNote = async (
    event: ObjectiveNoteActionEvent,
  ): Promise<Reply> => {
    const id = event.params['id'];
    const form = objectiveNoteEditFormSchema.safeParse(
      Object.fromEntries(await event.request.formData()),
    );
    if (id === undefined || !form.success) return this.unreadable();

    const { noteId, changes } = form.data;
    try {
      await this.client(event).editNote({ id, noteId, changes });
      return { note: { id: noteId, message: null } };
    } catch (error) {
      return this.refusal({ error, noteId, fallback: 'save' });
    }
  };

  readonly deleteNote = async (
    event: ObjectiveNoteActionEvent,
  ): Promise<Reply> => {
    const id = event.params['id'];
    const form = objectiveNoteDeleteFormSchema.safeParse(
      Object.fromEntries(await event.request.formData()),
    );
    if (id === undefined || !form.success) return this.unreadable();

    const { noteId } = form.data;
    try {
      await this.client(event).deleteNote({ id, noteId });
      return { note: { id: noteId, message: null } };
    } catch (error) {
      return this.refusal({ error, noteId, fallback: 'delete' });
    }
  };

  private client(event: ObjectiveNoteActionEvent): HttpObjectives {
    return new HttpObjectives({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }

  private unreadable(): Reply {
    return fail(400, {
      note: {
        id: null,
        message: 'That isn’t a change Dash can make to a note.',
      },
    });
  }

  private refusal(props: {
    error: unknown;
    noteId: string;
    fallback: 'save' | 'delete';
  }): Reply {
    const { error, noteId, fallback } = props;
    const known =
      error instanceof MissionControlError
        ? refusals.get(error.code)
        : undefined;
    if (known === undefined) {
      console.warn(
        `Mission Control did not ${fallback} the note ${noteId}: ${String(error)}`,
      );
    }
    const status = error instanceof MissionControlError ? error.status : 502;
    return fail(status >= 400 && status < 600 ? status : 502, {
      note: {
        id: noteId,
        message: known ?? `Mission Control didn’t ${fallback} that. Try again.`,
      },
    });
  }
}
