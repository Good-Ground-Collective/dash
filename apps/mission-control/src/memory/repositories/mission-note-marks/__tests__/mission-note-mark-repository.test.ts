import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { MissionNotesDatabase } from '#src/memory/__tests__/support/mission-notes-database.ts';
import { noteIds } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import type { MissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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
  workspaceId: foundingWorkspaceId,
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '979',
};
const ada = { key, ownerUserId: noteIds.ada };
const grace = { key, ownerUserId: noteIds.grace };
const first = new Date('2026-12-05T10:00:00Z');
const second = new Date('2026-12-05T11:00:00Z');

describe.each(subjects)('$label mission note marks', (subject) => {
  it.skipIf(subject.skip)(
    'finds nothing for a scope never marked',
    async () => {
      const marks = await subject.fresh();

      expect(await marks.find(ada)).toBeNull();
    },
  );

  it.skipIf(subject.skip)(
    'records a resume and leaves seen empty',
    async () => {
      const marks = await subject.fresh();

      await marks.recordResume({ key, at: first });

      expect(await marks.find(ada)).toEqual({ resumedAt: first, seenAt: null });
    },
  );

  it.skipIf(subject.skip)(
    'a later resume replaces the earlier one',
    async () => {
      const marks = await subject.fresh();
      await marks.recordResume({ key, at: first });

      await marks.recordResume({ key, at: second });

      expect(await marks.find(ada)).toEqual({
        resumedAt: second,
        seenAt: null,
      });
    },
  );
});

describe.each(subjects)('$label mission note marks seen', (subject) => {
  it.skipIf(subject.skip)('records seen beside an earlier resume', async () => {
    const marks = await subject.fresh();
    await marks.recordResume({ key, at: first });

    await marks.recordSeen({ ...ada, at: second });

    expect(await marks.find(ada)).toEqual({ resumedAt: first, seenAt: second });
  });

  it.skipIf(subject.skip)(
    'an earlier sighting does not move a later one back',
    async () => {
      const marks = await subject.fresh();
      await marks.recordSeen({ ...ada, at: second });

      await marks.recordSeen({ ...ada, at: first });

      expect(await marks.find(ada)).toEqual({
        resumedAt: null,
        seenAt: second,
      });
    },
  );

  it.skipIf(subject.skip)('a resume keeps an earlier seen', async () => {
    const marks = await subject.fresh();
    await marks.recordSeen({ ...ada, at: first });

    await marks.recordResume({ key, at: second });

    expect(await marks.find(ada)).toEqual({ resumedAt: second, seenAt: first });
  });

  it.skipIf(subject.skip)(
    'shares a resume with every member and keeps each sighting personal',
    async () => {
      const marks = await subject.fresh();
      await marks.recordResume({ key, at: first });

      await marks.recordSeen({ ...ada, at: second });

      expect(await marks.find(ada)).toEqual({
        resumedAt: first,
        seenAt: second,
      });
      expect(await marks.find(grace)).toEqual({
        resumedAt: first,
        seenAt: null,
      });
    },
  );

  it.skipIf(subject.skip)('keeps each workspace and scope apart', async () => {
    const marks = await subject.fresh();
    const elsewhere = { ...key, workspaceId: noteIds.otherWorkspace };
    await marks.recordResume({ key, at: first });
    await marks.recordSeen({ ...ada, at: second });

    for (const other of [
      elsewhere,
      { ...key, scopeId: '980' },
      { ...key, scopeKind: 'initiative' as const },
    ]) {
      expect(
        await marks.find({ key: other, ownerUserId: noteIds.ada }),
      ).toBeNull();
    }
  });
});
