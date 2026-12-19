import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { MissionNotesDatabase } from '#src/memory/__tests__/support/mission-notes-database.ts';
import { noteIds } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import type { MissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';

const databaseUrl = inject('databaseUrl');
let store: MissionNotesDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MissionNotesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mission_note_mark_repository',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

interface Subject {
  label: string;
  skip: boolean;
  fresh(): Promise<MissionNoteMarkRepository>;
}

const subjects: Subject[] = [
  {
    label: 'postgres',
    skip: databaseUrl === null,
    fresh: async () => {
      const database = MissionNotesDatabase.required(store);
      await database.reset();
      return database.marks;
    },
  },
  {
    label: 'in-memory',
    skip: false,
    fresh: async () => new InMemoryMissionNoteMarks(),
  },
];

const key: MissionNoteKey = {
  ownerUserId: noteIds.ada,
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '979',
};
const first = new Date('2026-12-05T10:00:00Z');
const second = new Date('2026-12-05T11:00:00Z');

describe.each(subjects)('$label mission note marks', (subject) => {
  it.skipIf(subject.skip)(
    'finds nothing for a scope never marked',
    async () => {
      const marks = await subject.fresh();

      expect(await marks.find(key)).toBeNull();
    },
  );

  it.skipIf(subject.skip)(
    'records a resume and leaves seen empty',
    async () => {
      const marks = await subject.fresh();

      await marks.recordResume({ key, at: first });

      expect(await marks.find(key)).toEqual({ resumedAt: first, seenAt: null });
    },
  );

  it.skipIf(subject.skip)(
    'a later resume replaces the earlier one',
    async () => {
      const marks = await subject.fresh();
      await marks.recordResume({ key, at: first });

      await marks.recordResume({ key, at: second });

      expect(await marks.find(key)).toEqual({
        resumedAt: second,
        seenAt: null,
      });
    },
  );

  it.skipIf(subject.skip)('records seen beside an earlier resume', async () => {
    const marks = await subject.fresh();
    await marks.recordResume({ key, at: first });

    await marks.recordSeen({ key, at: second });

    expect(await marks.find(key)).toEqual({ resumedAt: first, seenAt: second });
  });

  it.skipIf(subject.skip)(
    'an earlier sighting does not move a later one back',
    async () => {
      const marks = await subject.fresh();
      await marks.recordSeen({ key, at: second });

      await marks.recordSeen({ key, at: first });

      expect(await marks.find(key)).toEqual({
        resumedAt: null,
        seenAt: second,
      });
    },
  );

  it.skipIf(subject.skip)('a resume keeps an earlier seen', async () => {
    const marks = await subject.fresh();
    await marks.recordSeen({ key, at: first });

    await marks.recordResume({ key, at: second });

    expect(await marks.find(key)).toEqual({ resumedAt: second, seenAt: first });
  });

  it.skipIf(subject.skip)('keeps each owner and scope apart', async () => {
    const marks = await subject.fresh();
    await marks.recordResume({ key, at: first });

    expect(await marks.find({ ...key, ownerUserId: noteIds.grace })).toBeNull();
    expect(await marks.find({ ...key, scopeId: '980' })).toBeNull();
    expect(await marks.find({ ...key, scopeKind: 'initiative' })).toBeNull();
  });
});
