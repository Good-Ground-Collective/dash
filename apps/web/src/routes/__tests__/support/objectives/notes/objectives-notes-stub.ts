import { missionScopeKeySchema } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';
import {
  type ObjectiveNote,
  objectiveNoteChangesSchema,
  objectiveNoteSchema,
} from '#lib/api/objective-notes/objective-notes-contracts.ts';
import {
  NotesStubItems,
  notesClosedInitiativeId,
  notesEpicId,
  notesEpicScope,
} from './notes-stub-items.ts';

const seenBodySchema = z.object({ readAt: z.iso.datetime({ offset: true }) });

interface NotesStubReply {
  status: number;
  body: object;
}

/**
 * The notes `ObjectivesStub` serves over the passkeys epic and the closed Private beta initiative,
 * like Mission Control's `/objectives/:id/notes` routes. `GET` lists them, `POST …/seen` clears
 * every `isNew`, and `PATCH` and `DELETE …/:noteId` change and remove one.
 * `POST /objectives/__stub/notes-reset` restores the first notes,
 * `POST /objectives/__stub/notes-arrived` adds a new note to the epic and publishes
 * `mission.notes-changed`, and `POST /objectives/__stub/notes-changed` publishes it alone, as a
 * change made somewhere else would, for the scope in its JSON body or the epic's without one.
 * `POST /objectives/__stub/notes-fail` makes the next read of any notes answer 503.
 */
export class ObjectivesNotesStub {
  private notes = ObjectivesNotesStub.seeded();
  private failNextRead = false;

  reset(): void {
    this.notes = ObjectivesNotesStub.seeded();
    this.failNextRead = false;
  }

  /**
   * The stub's answer when `url` is a notes hook, or a notes route used by a signed-in person,
   * `null` for any other.
   */
  answer(props: {
    url: URL;
    method: string;
    body: string;
    signedIn: boolean;
    publish: (frame: { type: string; data: object }) => void;
  }): NotesStubReply | null {
    const { url } = props;
    if (url.pathname === '/objectives/__stub/notes-reset') {
      this.reset();
      return { status: 200, body: { reset: true } };
    }
    if (url.pathname === '/objectives/__stub/notes-arrived') {
      this.listOf(notesEpicId).unshift(NotesStubItems.arrival());
      props.publish({ type: 'mission.notes-changed', data: notesEpicScope });
      return { status: 200, body: { published: true } };
    }
    if (url.pathname === '/objectives/__stub/notes-changed') {
      const scope =
        props.body === ''
          ? notesEpicScope
          : missionScopeKeySchema.parse(JSON.parse(props.body));
      props.publish({ type: 'mission.notes-changed', data: scope });
      return { status: 200, body: { published: true } };
    }
    if (url.pathname === '/objectives/__stub/notes-fail') {
      this.failNextRead = true;
      return { status: 200, body: { failing: true } };
    }
    const route =
      /^\/objectives\/(?<id>[^/]+)\/notes(?:\/(?<rest>[^/]+))?$/u.exec(
        url.pathname,
      );
    const id = route?.groups?.['id'];
    if (id === undefined || !props.signedIn) return null;
    const rest = route?.groups?.['rest'];
    if (rest === undefined) return this.read(id);
    if (rest === 'seen') return this.markSeen({ id, body: props.body });
    return props.method === 'DELETE'
      ? this.remove({ id, noteId: rest })
      : this.edit({ id, noteId: rest, body: props.body });
  }

  private read(id: string): NotesStubReply {
    if (this.failNextRead) {
      this.failNextRead = false;
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    const notes = this.listOf(id);
    return {
      status: 200,
      body: {
        scope: notes[0]?.scope ?? notesEpicScope,
        notes,
        readAt: new Date().toISOString(),
      },
    };
  }

  private markSeen(props: { id: string; body: string }): NotesStubReply {
    const { id } = props;
    if (!ObjectivesNotesStub.isSeenBody(props.body)) {
      return { status: 400, body: { code: 'VALIDATION_FAILED' } };
    }
    this.notes.set(
      id,
      this.listOf(id).map((note) => ({ ...note, isNew: false })),
    );
    return { status: 204, body: {} };
  }

  private edit(props: {
    id: string;
    noteId: string;
    body: string;
  }): NotesStubReply {
    const notes = this.listOf(props.id);
    const at = notes.findIndex(({ noteId }) => noteId === props.noteId);
    const found = notes[at];
    if (found === undefined) {
      return { status: 404, body: { code: 'MISSION_NOTE_NOT_FOUND' } };
    }
    const changes = objectiveNoteChangesSchema.parse(JSON.parse(props.body));
    const edited = objectiveNoteSchema.parse({
      ...found,
      ...changes,
      editedAt: new Date().toISOString(),
    });
    notes[at] = edited;
    return { status: 200, body: edited };
  }

  private remove(props: { id: string; noteId: string }): NotesStubReply {
    const notes = this.listOf(props.id);
    if (!notes.some(({ noteId }) => noteId === props.noteId)) {
      return { status: 404, body: { code: 'MISSION_NOTE_NOT_FOUND' } };
    }
    this.notes.set(
      props.id,
      notes.filter(({ noteId }) => noteId !== props.noteId),
    );
    return { status: 204, body: {} };
  }

  private listOf(id: string): ObjectiveNote[] {
    return this.notes.get(id) ?? [];
  }

  /** Whether the posted JSON is a body Mission Control's seen route would take. */
  private static isSeenBody(raw: string): boolean {
    try {
      return seenBodySchema.safeParse(JSON.parse(raw)).success;
    } catch {
      return false;
    }
  }

  private static seeded(): Map<string, ObjectiveNote[]> {
    return new Map([
      [notesEpicId, NotesStubItems.epic()],
      [notesClosedInitiativeId, NotesStubItems.closedInitiative()],
    ]);
  }
}
