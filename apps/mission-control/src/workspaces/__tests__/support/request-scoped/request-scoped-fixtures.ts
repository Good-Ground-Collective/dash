import type { PgTable } from 'drizzle-orm/pg-core';

import { missionNoteMarkTable } from '#src/memory/repositories/mission-note-marks/mission-note-marks-table.ts';
import { missionNoteResumeTable } from '#src/memory/repositories/mission-note-marks/mission-note-resumes-table.ts';
import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import { missionStatusTable } from '#src/missions/repositories/mission-statuses/mission-statuses-table.ts';
import { missionStopTable } from '#src/missions/repositories/mission-stops/mission-stops-table.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskBenchSettingsTable } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-table.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskImageTable } from '#src/tasks/repositories/task-images/task-images-table.ts';
import { taskSettingsTable } from '#src/tasks/repositories/task-settings/task-settings-table.ts';
import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import type { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';
import type { RequestParents } from '#src/workspaces/__tests__/support/request-scoped/seeded-request-parents.ts';

/** A column's value in a seeded row. */
type RequestValue = string | number | Date | Record<string, never> | null;

/** The columns of a seeded row that the test names, by property. */
type RequestRow = Record<string, RequestValue>;

/** How the isolation test stores, recognises and rewrites one table's row. */
export interface RequestScopedFixture {
  readonly table: PgTable;
  /** The one row of the table in the parents' workspace. */
  row(parents: RequestParents): RequestRow;
  /** A change to a column that `row` names, so a row it reached no longer matches. */
  readonly change: RequestRow;
  /** Whether `seed` must store the row, or the parents already did. */
  readonly storedWithParents?: boolean;
}

const at = new Date('2026-11-26T12:00:00Z');

const scope = { scopeKind: 'epic', scopeId: 'E' } as const;

export const requestScopedFixtures = {
  task: {
    table: taskTable,
    row: ({ task, workspaceId }) => ({
      id: task,
      workspaceId,
      question: 'Why?',
    }),
    change: { question: 'rewritten' },
    storedWithParents: true,
  },
  research_thread: {
    table: researchThreadTable,
    row: ({ thread, workspaceId }) => ({
      id: thread,
      workspaceId,
      title: 'A thread',
    }),
    change: { title: 'rewritten' },
    storedWithParents: true,
  },
  task_settings: {
    table: taskSettingsTable,
    row: ({ bench, workspaceId }) => ({
      ownerUserId: bench,
      workspaceId,
      defaultBenchId: null,
      updatedAt: at,
    }),
    change: { updatedAt: new Date('2026-11-27T12:00:00Z') },
  },
  task_transcript_entry: {
    table: taskTranscriptEntryTable,
    row: ({ task, workspaceId }) => ({
      workspaceId,
      taskId: task,
      seq: 1,
      role: 'agent',
      text: 'Looking.',
    }),
    change: { text: 'rewritten' },
  },
  task_chat_message: {
    table: taskChatMessageTable,
    row: ({ task }) => ({ taskId: task, seq: 1, text: 'hello' }),
    change: { text: 'rewritten' },
  },
  task_image: {
    table: taskImageTable,
    row: ({ task, bench }) => ({
      ownerUserId: bench,
      taskId: task,
      sha256: 'a'.repeat(64),
      mediaType: 'image/png',
      bytes: 1,
      objectKey: task,
    }),
    change: { bytes: 2 },
  },
  task_bench_settings: {
    table: taskBenchSettingsTable,
    row: ({ bench }) => ({
      benchId: bench,
      taskTimeLimitMinutes: 90,
      chatSilenceLimitMinutes: 120,
      chatIdleTimeoutMinutes: 5,
      maxSlots: 1,
    }),
    change: { maxSlots: 2 },
  },
  mission_status: {
    table: missionStatusTable,
    row: ({ bench, workspaceId }) => ({
      workspaceId,
      reportedBy: bench,
      ...scope,
      sessionId: 'session',
      harness: 'claude',
      message: {},
      emittedAt: at,
    }),
    change: { harness: 'rewritten' },
  },
  mission_stop: {
    table: missionStopTable,
    row: ({ bench, task }) => ({
      id: task,
      sessionId: 'session',
      reportedBy: bench,
      requestedByUserId: bench,
      ...scope,
      message: {},
      requestedAt: at,
    }),
    change: { sessionId: 'rewritten' },
  },
  mission_note: {
    table: missionNoteTable,
    row: ({ task, workspaceId }) => ({
      id: task,
      workspaceId,
      ...scope,
      kind: 'decision',
      fields: {},
      author: {},
      writtenAt: at,
    }),
    change: { scopeId: 'rewritten' },
  },
  mission_note_mark: {
    table: missionNoteMarkTable,
    row: ({ bench, workspaceId }) => ({
      workspaceId,
      ownerUserId: bench,
      ...scope,
      seenAt: at,
    }),
    change: { scopeId: 'rewritten' },
  },
  mission_note_resume: {
    table: missionNoteResumeTable,
    row: ({ workspaceId }) => ({ workspaceId, ...scope, resumedAt: at }),
    change: { scopeId: 'rewritten' },
  },
} satisfies Record<(typeof requestScopedTables)[number], RequestScopedFixture>;
