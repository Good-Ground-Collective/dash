import {
  MissionScopeKey,
  type MissionScopeKeyValue,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { PersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type {
  MissionNoteFields,
  MissionNoteKey,
} from '#src/memory/contracts/mission-note.ts';
import type {
  ObjectiveNote,
  ObjectiveNotesResponse,
} from '#src/memory/contracts/objective-note.ts';
import { MissionNoteNotFoundError } from '#src/memory/errors.ts';
import type { MissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';
import type { MissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import { MissionNoteUpdates } from '#src/memory/services/mission-note-updates/mission-note-updates.ts';
import { ObjectiveNoteEdits } from '#src/memory/services/objective-notes/objective-note-edits.ts';
import { ObjectiveNoteViews } from '#src/memory/services/objective-notes/objective-note-views.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

export interface ObjectiveNotes {
  /** Every note filed under the scope key of the objective with tracker node id `objectiveId` among the workspace's connections, replaced ones and fixed problems included, newest first, for an open or a closed objective. Throws `ObjectiveNotFoundError` when the workspace has no such objective. */
  list(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveNotesResponse>;
  /** Lays `changes` over the note's fields, keeping the author, and answers the changed note. Throws `ObjectiveNotFoundError` as `list` does, `MissionNoteNotFoundError` when the objective holds no such note of the workspace's, and `MissionNoteEditInvalidError` for changes its kind refuses. */
  edit(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
    noteId: string;
    changes: MissionNoteFields;
  }): Promise<ObjectiveNote>;
  /** Deletes the note; a note it had replaced becomes current again. Throws as `edit` does, except for invalid changes. */
  delete(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
    noteId: string;
  }): Promise<void>;
  /** Records that the person has seen the notes Mission Control held at `readAt`, the time `list` answered, so none of those is new to them until the mission resumes again; a note received after `readAt` stays new. A `readAt` later than now counts as now. An earlier sighting is never moved back. Throws `ObjectiveNotFoundError` as `list` does. */
  markSeen(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
    readAt: Date;
  }): Promise<void>;
}

const storedObjectiveNotesPropsSchema = z.object({
  objectives: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  notes:
    z.custom<
      Pick<
        MissionNoteRepository,
        'find' | 'listNewestFirst' | 'edit' | 'delete'
      >
    >(),
  marks: z.custom<Pick<MissionNoteMarkRepository, 'find' | 'recordSeen'>>(),
  liveEvents: z.custom<LiveEvents>(),
  people: z.custom<PersonNames>(),
});

/** Reads and changes the notes of an objective by its URL, since objectives are replaced on every sync and notes carry no tracker id. */
export class StoredObjectiveNotes implements ObjectiveNotes {
  private readonly objectives: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly notes: Pick<
    MissionNoteRepository,
    'find' | 'listNewestFirst' | 'edit' | 'delete'
  >;
  private readonly marks: Pick<
    MissionNoteMarkRepository,
    'find' | 'recordSeen'
  >;
  private readonly updates: MissionNoteUpdates;
  private readonly people: PersonNames;

  constructor(props: z.input<typeof storedObjectiveNotesPropsSchema>) {
    const parsed = storedObjectiveNotesPropsSchema.parse(props);
    this.objectives = parsed.objectives;
    this.notes = parsed.notes;
    this.marks = parsed.marks;
    this.updates = new MissionNoteUpdates({ liveEvents: parsed.liveEvents });
    this.people = parsed.people;
  }

  async list(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveNotesResponse> {
    const key = await this.keyOf(props);
    const readAt = new Date();
    return {
      scope: StoredObjectiveNotes.scopeOf(key),
      notes: await this.read({ key, userId: props.userId }),
      readAt: readAt.toISOString(),
    };
  }

  async edit(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
    noteId: string;
    changes: MissionNoteFields;
  }): Promise<ObjectiveNote> {
    const key = await this.keyOf(props);
    const note = await this.noteIn({ key, id: props.noteId });

    const changed = await this.notes.edit({
      workspaceId: props.workspaceId,
      id: props.noteId,
      fields: ObjectiveNoteEdits.checked({ note, changes: props.changes }),
      editedAt: new Date(),
    });
    if (changed === null) {
      throw new MissionNoteNotFoundError({ id: props.noteId });
    }

    this.updates.announce({
      workspaceId: props.workspaceId,
      scope: StoredObjectiveNotes.scopeOf(key),
    });
    const read = await this.read({ key, userId: props.userId });
    const view = read.find(({ noteId }) => noteId === props.noteId);
    if (view === undefined) {
      throw new MissionNoteNotFoundError({ id: props.noteId });
    }
    return view;
  }

  async delete(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
    noteId: string;
  }): Promise<void> {
    const key = await this.keyOf(props);
    await this.noteIn({ key, id: props.noteId });

    await this.notes.delete({
      workspaceId: props.workspaceId,
      id: props.noteId,
    });
    this.updates.announce({
      workspaceId: props.workspaceId,
      scope: StoredObjectiveNotes.scopeOf(key),
    });
  }

  async markSeen(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
    readAt: Date;
  }): Promise<void> {
    const key = await this.keyOf(props);

    await this.marks.recordSeen({
      key,
      ownerUserId: props.userId,
      at: new Date(Math.min(props.readAt.getTime(), Date.now())),
    });
    this.updates.announceToReader({
      userId: props.userId,
      workspaceId: props.workspaceId,
      scope: StoredObjectiveNotes.scopeOf(key),
    });
  }

  private async read(props: {
    key: MissionNoteKey;
    userId: string;
  }): Promise<ObjectiveNote[]> {
    const { key, userId } = props;
    const records = await this.notes.listNewestFirst(key);
    const answererIds = records.flatMap(({ author, ownerUserId }) =>
      author.kind === 'owner' && ownerUserId !== null ? [ownerUserId] : [],
    );
    return ObjectiveNoteViews.of({
      records,
      mark: await this.marks.find({ key, ownerUserId: userId }),
      people: await this.people.named([...new Set(answererIds)]),
    });
  }

  private async noteIn(props: { key: MissionNoteKey; id: string }) {
    const note = await this.notes.find({
      workspaceId: props.key.workspaceId,
      id: props.id,
    });
    if (
      note?.repository !== props.key.repository ||
      note.scopeKind !== props.key.scopeKind ||
      note.scopeId !== props.key.scopeId
    ) {
      throw new MissionNoteNotFoundError({ id: props.id });
    }
    return note;
  }

  private async keyOf(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<MissionNoteKey> {
    const connections = await this.objectives.recordsFor({
      workspaceId: props.workspaceId,
    });

    for (const { records } of connections) {
      const initiative = records.initiatives.find(
        ({ nodeId }) => nodeId === props.objectiveId,
      );
      const epic = records.epics.find(
        ({ nodeId }) => nodeId === props.objectiveId,
      );
      const scope =
        initiative === undefined
          ? epic === undefined
            ? null
            : MissionScopeKey.of({ kind: 'epic', id: epic.url })
          : MissionScopeKey.of({ kind: 'initiative', id: initiative.url });
      if (scope !== null) {
        return {
          workspaceId: props.workspaceId,
          repository: scope.repository,
          scopeKind: scope.kind,
          scopeId: scope.id,
        };
      }
    }
    throw new ObjectiveNotFoundError({ id: props.objectiveId });
  }

  private static scopeOf(key: MissionNoteKey): MissionScopeKeyValue {
    return { repository: key.repository, kind: key.scopeKind, id: key.scopeId };
  }
}
