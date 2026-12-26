import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { WorkspaceSwitch } from '#src/auth/__tests__/support/workspaces/workspace-switch.ts';
import { ObjectiveNotesHarness } from '#src/memory/__tests__/support/objective-notes-harness.ts';
import type { MissionNoteRecord } from '#src/memory/contracts/mission-note.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const unknownId = '00000000-0000-4000-8000-000000000999';

let served: ObjectiveNotesHarness;
let graceCookie: string;
let ours: MissionNoteRecord;
let theirs: MissionNoteRecord;

beforeEach(async () => {
  served = await ObjectiveNotesHarness.start();
  await served.trackEpic();
  graceCookie = await served.accounts.signIn({ email: 'grace@example.com' });
  const graceId = served.accounts.personIdOf({ email: 'grace@example.com' });
  const elsewhere = await WorkspaceSwitch.toNew({
    accounts: served.accounts,
    userId: graceId,
    cookie: graceCookie,
  });
  await served.trackEpic({
    nodeId: 'graceNode',
    connectedBy: graceId,
    workspaceId: elsewhere,
  });
  ours = await served.seed('decision');
  theirs = await served.seed('decision', {
    workspaceId: elsewhere,
    ownerUserId: graceId,
  });
});

afterEach(async () => {
  await served.stop();
});

/** Each side of the two workspaces, with the note of the other. */
class Sides {
  static both() {
    const here = { cookie: served.cookie, objective: 'epicNode' };
    const there = { cookie: graceCookie, objective: 'graceNode' };
    return [
      { ...here, own: ours, other: theirs },
      { ...there, own: theirs, other: ours },
    ];
  }
}

describe('notes of two workspaces over the same epic', () => {
  it('lists each workspace its own notes alone', async () => {
    for (const { cookie, objective, own } of Sides.both()) {
      const response = await served.request({
        method: 'GET',
        url: `/objectives/${objective}/notes`,
        cookie,
      });

      expect(response.body).toMatchObject({ notes: [{ noteId: own.id }] });
      expect(response.body).toHaveProperty('notes.length', 1);
    }
  });

  it.each(['PATCH', 'DELETE'] as const)(
    'answers %s of the other’s note as it does an unknown id, and changes nothing',
    async (method) => {
      for (const { cookie, objective, other } of Sides.both()) {
        const send = (noteId: string) =>
          served.request({
            method,
            url: `/objectives/${objective}/notes/${noteId}`,
            payload: { choice: 'On disk' },
            cookie,
          });

        const refused = await send(other.id);
        const unknown = await send(unknownId);

        expect(refused.statusCode).toBe(404);
        expect(JSON.stringify(refused.body).replace(other.id, unknownId)).toBe(
          JSON.stringify(unknown.body),
        );
      }
      expect(
        await served.notes.find({
          workspaceId: foundingWorkspaceId,
          id: ours.id,
        }),
      ).toEqual(ours);
      expect(served.notes.size()).toBe(2);
      expect(served.published).toEqual([]);
    },
  );

  it('marks only the reader’s workspace seen', async () => {
    const key = {
      workspaceId: theirs.workspaceId,
      repository: theirs.repository,
      scopeKind: theirs.scopeKind,
      scopeId: theirs.scopeId,
    };

    await served.request({
      method: 'POST',
      url: '/objectives/epicNode/notes/seen',
      payload: { readAt: '2026-12-05T12:00:00Z' },
    });

    expect(
      await served.marks.find({ key, ownerUserId: served.ownerId() }),
    ).toBeNull();
  });
});

describe('notes a colleague wrote', () => {
  it('any member of the workspace deletes them', async () => {
    const colleagues = await served.seed('observation', {
      ownerUserId: served.accounts.personIdOf({ email: 'grace@example.com' }),
    });

    const response = await served.request({
      method: 'DELETE',
      url: `/objectives/epicNode/notes/${colleagues.id}`,
    });

    expect(response.statusCode).toBe(204);
  });
});
