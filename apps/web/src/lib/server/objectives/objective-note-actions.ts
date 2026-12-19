import { type ActionFailure, fail } from '@sveltejs/kit';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';
import { objectiveNoteDeleteFormSchema } from '#lib/objectives/notes/objective-note-delete-form.ts';
import { objectiveNoteEditFormSchema } from '#lib/objectives/notes/objective-note-edit-form.ts';
import type { ObjectiveNoteResult } from '#lib/objectives/notes/objective-note-result.ts';
import type { ObjectiveNoteActionEvent } from '#lib/server/objectives/objective-note-action-event.ts';
import {
  type ObjectiveNoteActionsProps,
  objectiveNoteActionsPropsSchema,
} from '#lib/server/objectives/objective-note-actions-props.ts';

/** The seen form: the time Mission Control read the notes the owner was shown. */
const objectiveNotesSeenFormSchema = z.object({
  readAt: z.iso.datetime({ offset: true }),
});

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
 * The Objective page's `?/editNote`, `?/deleteNote` and `?/markNotesSeen` form actions: change or
 * remove one of the objective's notes, or record that the owner has read them, through Mission
 * Control from the web server.
 */
export interface ObjectiveNoteActions {
  readonly editNote: (event: ObjectiveNoteActionEvent) => Promise<Reply>;
  readonly deleteNote: (event: ObjectiveNoteActionEvent) => Promise<Reply>;
  readonly markNotesSeen: (event: ObjectiveNoteActionEvent) => Promise<Reply>;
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
    const posted = Object.fromEntries(await event.request.formData());
    const form = objectiveNoteEditFormSchema.safeParse(posted);
    if (id === undefined || !form.success) {
      return this.unreadable({ posted, explainBlankFields: true });
    }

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
    const posted = Object.fromEntries(await event.request.formData());
    const form = objectiveNoteDeleteFormSchema.safeParse(posted);
    if (id === undefined || !form.success) {
      return this.unreadable({ posted, explainBlankFields: false });
    }

    const { noteId } = form.data;
    try {
      await this.client(event).deleteNote({ id, noteId });
      return { note: { id: noteId, message: null } };
    } catch (error) {
      return this.refusal({ error, noteId, fallback: 'delete' });
    }
  };

  readonly markNotesSeen = async (
    event: ObjectiveNoteActionEvent,
  ): Promise<Reply> => {
    const id = event.params['id'];
    const posted = Object.fromEntries(await event.request.formData());
    const form = objectiveNotesSeenFormSchema.safeParse(posted);
    if (id === undefined || !form.success) return this.unreadable({ posted });
    try {
      await this.client(event).markNotesSeen({ id, readAt: form.data.readAt });
      return { note: { id: null, message: null } };
    } catch (error) {
      console.warn(
        `Mission Control did not record the notes of ${id} as seen: ${String(error)}`,
      );
      return fail(502, {
        note: { id: null, message: 'Mission Control didn’t record that.' },
      });
    }
  };

  private client(event: ObjectiveNoteActionEvent): HttpObjectives {
    return new HttpObjectives({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }

  /** Refuses a form Dash can't act on, naming the note it was posted for when it names one. */
  private unreadable(props: {
    posted: Record<string, FormDataEntryValue>;
    explainBlankFields?: boolean;
  }): Reply {
    const noteId =
      objectiveNoteDeleteFormSchema.safeParse(props.posted).data?.noteId ??
      null;
    const blank =
      props.explainBlankFields === true
        ? ' Mission Control can’t clear a field, so leave at least one with words.'
        : '';
    return fail(400, {
      note: {
        id: noteId,
        message: `That isn’t a change Dash can make to a note.${blank}`,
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
