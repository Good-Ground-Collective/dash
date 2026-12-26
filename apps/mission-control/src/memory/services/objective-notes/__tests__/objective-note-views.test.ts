import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { ObjectiveNoteViews } from '#src/memory/services/objective-notes/objective-note-views.ts';
import { InMemoryPersonNames } from '#src/auth/__tests__/support/people/in-memory-person-names.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { TrackedEpics } from '#src/memory/__tests__/support/tracked-epics.ts';
import type { MissionNoteDraft } from '#src/memory/contracts/mission-note.ts';
import { StoredObjectiveNotes } from '#src/memory/services/objective-notes/objective-notes.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = { userId: noteIds.ada, name: 'Ada' };
const grace = { userId: noteIds.grace, name: 'Grace' };
const answered: MissionNoteDraft['author'] = {
  kind: 'owner',
  answeredIn: 'dash',
  questionId: 'c0000000-0000-4000-8000-000000000001',
};

const resumedAt = new Date('2026-12-05T10:00:00Z');

class Received {
  static async at(at: string) {
    const stored = await new InMemoryMissionNotes().store(
      MissionNoteFixtures.draft('decision'),
    );
    if (stored.kind !== 'created') {
      throw new Error('the fixture note was not stored');
    }
    return { ...stored.note, receivedAt: new Date(at) };
  }
}

describe('ObjectiveNoteViews.isNew', () => {
  it('a note received at the resume is new', async () => {
    const record = await Received.at('2026-12-05T10:00:00Z');

    expect(
      ObjectiveNoteViews.isNew({
        record,
        mark: { resumedAt, seenAt: null },
      }),
    ).toBe(true);
  });

  it('a note received at the moment the owner saw the notes is not new', async () => {
    const record = await Received.at('2026-12-05T10:30:00Z');

    expect(
      ObjectiveNoteViews.isNew({
        record,
        mark: { resumedAt, seenAt: new Date('2026-12-05T10:30:00Z') },
      }),
    ).toBe(false);
  });

  it('a note received after the owner saw the notes is new', async () => {
    const record = await Received.at('2026-12-05T11:30:00Z');

    expect(
      ObjectiveNoteViews.isNew({
        record,
        mark: { resumedAt, seenAt: new Date('2026-12-05T11:00:00Z') },
      }),
    ).toBe(true);
  });

  it('no mark or no resume means nothing is new', async () => {
    const record = await Received.at('2026-12-05T10:30:00Z');

    expect(ObjectiveNoteViews.isNew({ record, mark: null })).toBe(false);
    expect(
      ObjectiveNoteViews.isNew({
        record,
        mark: { resumedAt: null, seenAt: null },
      }),
    ).toBe(false);
  });
});

class Tracked {
  static async listing(notes: InMemoryMissionNotes) {
    const records = new InMemoryObjectiveRecords();
    await TrackedEpics.add({ records, connectedBy: noteIds.ada });
    const service = new StoredObjectiveNotes({
      objectives: records,
      notes,
      marks: new InMemoryMissionNoteMarks(),
      liveEvents: new InProcessLiveEvents(),
      people: new InMemoryPersonNames({
        users: [
          { id: ada.userId, name: ada.name },
          { id: grace.userId, name: grace.name },
        ],
      }),
    });
    const listed = await service.list({
      userId: noteIds.ada,
      workspaceId: foundingWorkspaceId,
      objectiveId: 'epicNode',
    });
    return listed.notes;
  }
}

describe('ObjectiveNoteViews.of answeredBy', () => {
  let notes: InMemoryMissionNotes;

  beforeEach(() => {
    notes = new InMemoryMissionNotes();
  });

  it('names the person an owner note was kept from, whoever is reading', async () => {
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        author: answered,
        ownerUserId: grace.userId,
      }),
    );

    expect(await Tracked.listing(notes)).toMatchObject([{ answeredBy: grace }]);
  });

  it('names nobody for an agent note, though it has an owner', async () => {
    await notes.store(
      MissionNoteFixtures.draft('decision', { ownerUserId: grace.userId }),
    );

    expect(await Tracked.listing(notes)).toMatchObject([{ answeredBy: null }]);
  });

  it('names who answered the replacing note apart from who answered the replaced one', async () => {
    const earlier = MissionNoteFixtures.draft('decision', {
      author: answered,
      ownerUserId: ada.userId,
      writtenAt: new Date('2026-12-05T10:00:00Z'),
    });
    await notes.store(earlier);
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        author: answered,
        ownerUserId: grace.userId,
        replaces: earlier.id,
        writtenAt: new Date('2026-12-05T11:00:00Z'),
      }),
    );

    expect(await Tracked.listing(notes)).toMatchObject([
      { answeredBy: grace, replacedBy: null },
      { answeredBy: ada, replacedBy: { answeredBy: grace } },
    ]);
  });

  it('names nobody when the account of an owner note is not found', async () => {
    await notes.store(
      MissionNoteFixtures.draft('decision', {
        author: answered,
        ownerUserId: '00000000-0000-4000-8000-0000000000e9',
      }),
    );

    expect(await Tracked.listing(notes)).toMatchObject([{ answeredBy: null }]);
  });
});
