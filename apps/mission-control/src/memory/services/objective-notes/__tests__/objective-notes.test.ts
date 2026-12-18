import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import { TrackedEpics } from '#src/memory/__tests__/support/tracked-epics.ts';
import { MissionNoteNotFoundError } from '#src/memory/errors.ts';
import { StoredObjectiveNotes } from '#src/memory/services/objective-notes/objective-notes.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const key: MissionNoteKey = {
  ownerUserId: noteIds.ada,
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '979',
};
const resumedAt = new Date('2026-12-05T10:00:00Z');

let notes: InMemoryMissionNotes;
let marks: InMemoryMissionNoteMarks;
let records: InMemoryObjectiveRecords;
let service: StoredObjectiveNotes;

beforeEach(async () => {
  notes = new InMemoryMissionNotes();
  marks = new InMemoryMissionNoteMarks();
  records = new InMemoryObjectiveRecords();
  await TrackedEpics.add({ records, connectedBy: noteIds.ada });
  service = new StoredObjectiveNotes({
    objectives: records,
    notes,
    marks,
    liveEvents: new InProcessLiveEvents(),
  });
});

const ada = {
  notes: async () =>
    (await service.list({ userId: noteIds.ada, objectiveId: 'epicNode' }))
      .notes,
};

describe('StoredObjectiveNotes marking notes new', () => {
  it('a note written after the resume is new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        writtenAt: new Date('2026-12-05T10:30:00Z'),
      }),
    );

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });

  it('a note written before the resume is not new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        writtenAt: new Date('2026-12-05T09:59:59Z'),
      }),
    );

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });

  it('a note written at the resume is new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    await notes.store(
      MissionNoteFixtures.draft('decision', { writtenAt: resumedAt }),
    );

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });

  it('a note seen after it was written is not new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        writtenAt: new Date('2026-12-05T10:30:00Z'),
      }),
    );

    await service.markSeen({ userId: noteIds.ada, objectiveId: 'epicNode' });

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });

  it('a note written after the owner saw the notes is new again', async () => {
    await marks.recordResume({ key, at: resumedAt });
    await marks.recordSeen({ key, at: new Date('2026-12-05T11:00:00Z') });
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        writtenAt: new Date('2026-12-05T11:30:00Z'),
      }),
    );

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });

  it('no resume means nothing is new', async () => {
    await notes.store(MissionNoteFixtures.draft('decision'));

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });
});

describe('StoredObjectiveNotes listing notes', () => {
  it('a closed objective still lists its notes', async () => {
    await TrackedEpics.add({
      records,
      connectedBy: noteIds.ada,
      nodeId: 'closedNode',
      state: 'closed',
    });
    await notes.store(MissionNoteFixtures.draft('handoff'));

    const listed = await service.list({
      userId: noteIds.ada,
      objectiveId: 'closedNode',
    });

    expect(listed.notes).toHaveLength(1);
  });

  it('shows what replaced a note and whose it is', async () => {
    const earlier = MissionNoteFixtures.draft('decision', {
      writtenAt: new Date('2026-12-05T09:00:00Z'),
    });
    const later = MissionNoteFixtures.draft('decision', {
      replaces: earlier.id,
      fields: { question: 'Which store?', choice: 'On disk' },
    });
    await notes.store(earlier);
    await notes.store(later);

    expect(await ada.notes()).toMatchObject([
      { noteId: later.id, replacedBy: null },
      {
        noteId: earlier.id,
        replacedBy: {
          noteId: later.id,
          kind: 'decision',
          author: { kind: 'agent', reporterName: 'desk-bench' },
          fields: { choice: 'On disk' },
        },
      },
    ]);
  });

  it('an objective of another person is not found', async () => {
    await expect(
      service.list({ userId: noteIds.grace, objectiveId: 'epicNode' }),
    ).rejects.toBeInstanceOf(ObjectiveNotFoundError);
  });

  it('a note of another objective is not found', async () => {
    const elsewhere = MissionNoteFixtures.draft('decision', { scopeId: '980' });
    await notes.store(elsewhere);

    await expect(
      service.delete({
        userId: noteIds.ada,
        objectiveId: 'epicNode',
        noteId: elsewhere.id,
      }),
    ).rejects.toBeInstanceOf(MissionNoteNotFoundError);
  });
});
