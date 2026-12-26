import { missionMemory } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryPersonNames } from '#src/auth/__tests__/support/people/in-memory-person-names.ts';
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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const key: MissionNoteKey = {
  workspaceId: foundingWorkspaceId,
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '979',
};
const widgetsEpic = {
  repository: 'example/widgets',
  kind: 'epic',
  id: '979',
} as const;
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
    people: new InMemoryPersonNames(),
  });
});

const listing = {
  userId: noteIds.ada,
  workspaceId: foundingWorkspaceId,
  objectiveId: 'epicNode',
};

const ada = {
  notes: async () => (await service.list(listing)).notes,
};
const grace = {
  notes: async () =>
    (await service.list({ ...listing, userId: noteIds.grace })).notes,
};

describe('StoredObjectiveNotes marking notes new', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('a note received after the resume is new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:30:00Z'));
    await notes.store(MissionNoteFixtures.draft('decision'));

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });

  it('a note the agent wrote before the resume but Mission Control received after it is new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:30:00Z'));
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        writtenAt: new Date('2026-12-05T08:00:00Z'),
      }),
    );

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });

  it('a note received before the resume is not new, whatever the agent wrote', async () => {
    vi.setSystemTime(new Date('2026-12-05T09:59:59Z'));
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        writtenAt: new Date('2026-12-05T10:30:00Z'),
      }),
    );
    await marks.recordResume({ key, at: resumedAt });

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });
});

describe('StoredObjectiveNotes marking notes new at the edges', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('a note received at the resume is new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    await notes.store(MissionNoteFixtures.draft('decision'));

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });

  it('a note received before the owner saw the notes is not new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:30:00Z'));
    await notes.store(MissionNoteFixtures.draft('decision'));
    vi.setSystemTime(new Date('2026-12-05T10:45:00Z'));

    await service.markSeen({
      ...listing,
      readAt: new Date('2026-12-05T10:45:00Z'),
    });

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });

  it('a note received at the moment the owner saw the notes is not new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:30:00Z'));
    await notes.store(MissionNoteFixtures.draft('decision'));
    await marks.recordSeen({
      key,
      ownerUserId: noteIds.ada,
      at: new Date('2026-12-05T10:30:00Z'),
    });

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });

  it('a note delivered late, after the owner last saw the notes, is new again', async () => {
    await marks.recordResume({ key, at: resumedAt });
    await marks.recordSeen({
      key,
      ownerUserId: noteIds.ada,
      at: new Date('2026-12-05T11:00:00Z'),
    });
    vi.setSystemTime(new Date('2026-12-05T11:30:00Z'));
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        writtenAt: new Date('2026-12-05T10:15:00Z'),
      }),
    );

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });

  it('no resume means nothing is new', async () => {
    await notes.store(MissionNoteFixtures.draft('decision'));

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });
});

describe('StoredObjectiveNotes marking notes seen by read time', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('a note received between the read and the mark stays new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:30:00Z'));
    await notes.store(MissionNoteFixtures.draft('decision'));
    vi.setSystemTime(new Date('2026-12-05T10:40:00Z'));
    const { readAt } = await service.list(listing);
    vi.setSystemTime(new Date('2026-12-05T10:41:00Z'));
    await notes.store(MissionNoteFixtures.draft('observation'));
    vi.setSystemTime(new Date('2026-12-05T10:50:00Z'));

    await service.markSeen({
      ...listing,
      readAt: new Date(readAt),
    });

    const seenByKind = Object.fromEntries(
      (await ada.notes()).map((note) => [note.kind, note.isNew]),
    );
    expect(seenByKind).toEqual({ observation: true, decision: false });
  });

  it('a mark with an older read time does not move an existing mark back', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:30:00Z'));
    await notes.store(MissionNoteFixtures.draft('decision'));
    vi.setSystemTime(new Date('2026-12-05T10:45:00Z'));
    await service.markSeen({
      ...listing,
      readAt: new Date('2026-12-05T10:45:00Z'),
    });

    await service.markSeen({
      ...listing,
      readAt: new Date('2026-12-05T10:20:00Z'),
    });

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });

  it('a read time later than now counts as now, so a later note stays new', async () => {
    await marks.recordResume({ key, at: resumedAt });
    vi.setSystemTime(new Date('2026-12-05T10:50:00Z'));
    await service.markSeen({
      ...listing,
      readAt: new Date('2026-12-06T10:50:00Z'),
    });
    vi.setSystemTime(new Date('2026-12-05T10:55:00Z'));
    await notes.store(MissionNoteFixtures.draft('decision'));

    expect(await ada.notes()).toMatchObject([{ isNew: true }]);
  });
});

describe('StoredObjectiveNotes marks of two members', () => {
  it('shares the resume and keeps what each has seen to themselves', async () => {
    await marks.recordResume({ key, at: resumedAt });
    await notes.store(MissionNoteFixtures.draft('decision'));

    await service.markSeen({ ...listing, readAt: new Date() });

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
    expect(await grace.notes()).toMatchObject([{ isNew: true }]);
  });
});

describe('StoredObjectiveNotes listed notes', () => {
  it('are mission-memory notes apart from what replaced them and whether they are new', async () => {
    const earlier = MissionNoteFixtures.draft('decision', {
      writtenAt: new Date('2026-12-05T09:00:00Z'),
    });
    const later = MissionNoteFixtures.draft('decision', {
      replaces: earlier.id,
      ticketRef: 'example/widgets#12',
    });
    const handoff = MissionNoteFixtures.draft('handoff');
    for (const draft of [earlier, later, handoff]) {
      await notes.store(draft);
    }

    const listed = await ada.notes();

    const memory = listed.map(
      ({ replacedBy: _replacedBy, isNew: _isNew, ...note }) => note,
    );
    expect(() =>
      missionMemory.schema.parse({ scope: widgetsEpic, notes: memory }),
    ).not.toThrow();
    expect(listed.find(({ noteId }) => noteId === later.id)).toMatchObject({
      replaces: earlier.id,
    });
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
      workspaceId: foundingWorkspaceId,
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
          choice: 'On disk',
        },
      },
    ]);
  });

  it('an objective of another workspace is not found', async () => {
    await expect(
      service.list({
        userId: noteIds.grace,
        workspaceId: otherWorkspaceId,
        objectiveId: 'epicNode',
      }),
    ).rejects.toBeInstanceOf(ObjectiveNotFoundError);
  });

  it('a note of another objective is not found', async () => {
    const elsewhere = MissionNoteFixtures.draft('decision', { scopeId: '980' });
    await notes.store(elsewhere);

    await expect(
      service.delete({
        ...listing,
        noteId: elsewhere.id,
      }),
    ).rejects.toBeInstanceOf(MissionNoteNotFoundError);
  });
});
