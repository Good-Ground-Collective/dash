import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import { TrackedEpics } from '#src/memory/__tests__/support/tracked-epics.ts';
import { StoredObjectiveNotes } from '#src/memory/services/objective-notes/objective-notes.ts';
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
    const { readAt } = await service.list({
      userId: noteIds.ada,
      objectiveId: 'epicNode',
    });
    vi.setSystemTime(new Date('2026-12-05T10:41:00Z'));
    await notes.store(MissionNoteFixtures.draft('observation'));
    vi.setSystemTime(new Date('2026-12-05T10:50:00Z'));

    await service.markSeen({
      userId: noteIds.ada,
      objectiveId: 'epicNode',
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
      userId: noteIds.ada,
      objectiveId: 'epicNode',
      readAt: new Date('2026-12-05T10:45:00Z'),
    });

    await service.markSeen({
      userId: noteIds.ada,
      objectiveId: 'epicNode',
      readAt: new Date('2026-12-05T10:20:00Z'),
    });

    expect(await ada.notes()).toMatchObject([{ isNew: false }]);
  });
});
