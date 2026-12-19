import { describe, expect, it } from 'vitest';

import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { ObjectiveNoteViews } from '#src/memory/services/objective-notes/objective-note-views.ts';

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
