import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, inject } from 'vitest';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { MissionNoteRepositorySubject } from '#src/memory/__tests__/support/cases/mission-note-case-suite.ts';
import { CurrentCases } from '#src/memory/__tests__/support/cases/current-cases.ts';
import { ManagementCases } from '#src/memory/__tests__/support/cases/management-cases.ts';
import { QuestionCases } from '#src/memory/__tests__/support/cases/question-cases.ts';
import { ReplacementCases } from '#src/memory/__tests__/support/cases/replacement-cases.ts';
import { StoreCases } from '#src/memory/__tests__/support/cases/store-cases.ts';
import { WorkspaceCases } from '#src/memory/__tests__/support/cases/workspace-cases.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import { MissionNotesDatabase } from '#src/memory/__tests__/support/mission-notes-database.ts';

const databaseUrl = inject('databaseUrl');
let store: MissionNotesDatabase | undefined;
let memory = new InMemoryMissionNotes();

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MissionNotesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mission_note_repository',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

const postgres: MissionNoteRepositorySubject = {
  label: 'postgres',
  skip: databaseUrl === null,
  repository: () => MissionNotesDatabase.required(store).notes,
  reset: () => MissionNotesDatabase.required(store).reset(),
  deleteKey: async (principalId) => {
    await MissionNotesDatabase.required(store)
      .database.system.delete(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, principalId));
  },
  removePerson: (userId) =>
    MissionNotesDatabase.required(store).removePerson(userId),
};

const inMemory: MissionNoteRepositorySubject = {
  label: 'in-memory',
  skip: false,
  repository: () => memory,
  reset: async () => {
    memory = new InMemoryMissionNotes();
  },
  deleteKey: async (principalId) => {
    memory.deleteKey(principalId);
  },
  removePerson: async (userId) => {
    memory.removePerson(userId);
  },
};

for (const subject of [postgres, inMemory]) {
  CurrentCases.define(subject);
  StoreCases.define(subject);
  ReplacementCases.define(subject);
  ManagementCases.define(subject);
  QuestionCases.define(subject);
  WorkspaceCases.define(subject);
}
