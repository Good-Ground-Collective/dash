import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ObjectiveNotesHarness } from '#src/memory/__tests__/support/objective-notes-harness.ts';
import type { MissionNoteRecord } from '#src/memory/contracts/mission-note.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: ObjectiveNotesHarness;
let note: MissionNoteRecord;

beforeEach(async () => {
  served = await ObjectiveNotesHarness.start();
  await served.trackEpic();
  note = await served.seed('decision');
  served.accounts.tables.workspaceMember.splice(0);
});

afterEach(async () => {
  await served.stop();
});

describe('objective note routes from a workspace the person has left', () => {
  it.each([
    { method: 'GET', path: () => '/objectives/epicNode/notes' },
    {
      method: 'PATCH',
      path: () => `/objectives/epicNode/notes/${note.id}`,
      payload: { statement: 'Changed' },
    },
    {
      method: 'DELETE',
      path: () => `/objectives/epicNode/notes/${note.id}`,
    },
    {
      method: 'POST',
      path: () => '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T12:00:00Z' },
    },
  ] as const)(
    'answers 409 to $method and changes nothing',
    async ({ method, path, ...rest }) => {
      const response = await served.request({
        method,
        url: path(),
        ...rest,
      });

      expect(response.statusCode).toBe(409);
      expect(response.body).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
      await expect(
        served.notes.find({ workspaceId: foundingWorkspaceId, id: note.id }),
      ).resolves.toEqual(note);
      await expect(
        served.marks.find({
          key: {
            workspaceId: foundingWorkspaceId,
            repository: note.repository,
            scopeKind: note.scopeKind,
            scopeId: note.scopeId,
          },
          ownerUserId: served.ownerId(),
        }),
      ).resolves.toBeNull();
      expect(served.published).toEqual([]);
    },
  );
});
