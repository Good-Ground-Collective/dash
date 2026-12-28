import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Research threads: listing, answering, which workspace sees them, and what happens to them with their owner. */
export class ThreadCases {
  static define(world: () => TaskWorld): void {
    ThreadCases.listsOwnThreadsNewestFirst(world);
    ThreadCases.ordersTiedThreadsById(world);
    ThreadCases.listsAnObjectivesThreads(world);
    ThreadCases.answersAndReopens(world);
    ThreadCases.keepsThreadsApart(world);
    ThreadCases.listsAWholeWorkspace(world);
    ThreadCases.refusesToDeleteAThreadStarter(world);
  }

  private static listsOwnThreadsNewestFirst(world: () => TaskWorld): void {
    it("lists the owner's threads by last activity, and by status when asked", async () => {
      const first = await world().threads.insert({
        thread: TaskFixtures.thread({ title: 'First' }),
        now: TaskFixtures.after(0),
      });
      const second = await world().threads.insert({
        thread: TaskFixtures.thread({ title: 'Second' }),
        now: TaskFixtures.after(10),
      });
      await world().threads.touch({
        workspaceId: foundingWorkspaceId,
        threadId: first.id,
        now: TaskFixtures.after(20),
      });
      await world().threads.setStatus({
        workspaceId: foundingWorkspaceId,
        threadId: second.id,
        status: 'answered',
        now: TaskFixtures.after(5),
      });

      const workspaceId = foundingWorkspaceId;
      const all = await world().threads.list({ workspaceId });
      expect(all.map((thread) => thread.title)).toEqual(['First', 'Second']);
      const open = await world().threads.list({ workspaceId, status: 'open' });
      expect(open.map((thread) => thread.title)).toEqual(['First']);
    });
  }

  private static ordersTiedThreadsById(world: () => TaskWorld): void {
    it('lists threads last active at the same time by id, highest first', async () => {
      const inserted: string[] = [];
      for (const title of ['One', 'Two', 'Three', 'Four', 'Five']) {
        const thread = await world().threads.insert({
          thread: TaskFixtures.thread({ title }),
          now: TaskFixtures.after(0),
        });
        inserted.push(thread.id);
      }

      const listed = await world().threads.list({
        workspaceId: foundingWorkspaceId,
      });

      expect(listed.map(({ id }) => id)).toEqual(inserted.toSorted().reverse());
    });
  }

  private static listsAnObjectivesThreads(world: () => TaskWorld): void {
    it("lists the owner's threads linked to an objective, newest first, and no one else's", async () => {
      const linked = (title: string, changes = {}) =>
        TaskFixtures.thread({
          title,
          scopeKind: 'epic',
          scopeId: '662',
          ...changes,
        });
      await world().threads.insert({
        thread: linked('Older'),
        now: TaskFixtures.after(0),
      });
      await world().threads.insert({
        thread: linked('Newer'),
        now: TaskFixtures.after(10),
      });
      await world().threads.insert({
        thread: linked('Other epic', { scopeId: '663' }),
        now: TaskFixtures.after(20),
      });
      await world().threads.insert({
        thread: TaskFixtures.thread({ title: 'Unlinked' }),
        now: TaskFixtures.after(30),
      });
      await world().threads.insert({
        thread: linked('Grace', { ownerUserId: taskIds.grace }),
        now: TaskFixtures.after(40),
      });
      await world().threads.insert({
        thread: linked('Elsewhere', { workspaceId: taskIds.otherWorkspace }),
        now: TaskFixtures.after(50),
      });

      const listed = await world().threads.listForObjective({
        workspaceId: foundingWorkspaceId,
        scopeId: '662',
      });

      expect(listed.map((thread) => thread.title)).toEqual([
        'Grace',
        'Newer',
        'Older',
      ]);
    });
  }

  private static answersAndReopens(world: () => TaskWorld): void {
    it('marks a thread answered with the time, and reopening clears it', async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread({
          scopeKind: 'epic',
          scopeId: '662',
          repository: 'example/widgets',
        }),
        now: TaskFixtures.after(0),
      });
      expect(thread).toMatchObject({
        status: 'open',
        answeredAt: null,
        scopeKind: 'epic',
        scopeId: '662',
        repository: 'example/widgets',
      });

      const answered = await world().threads.setStatus({
        workspaceId: foundingWorkspaceId,
        threadId: thread.id,
        status: 'answered',
        now: TaskFixtures.after(30),
      });
      expect(answered).toMatchObject({
        status: 'answered',
        answeredAt: TaskFixtures.after(30),
        updatedAt: TaskFixtures.after(30),
      });

      const reopened = await world().threads.setStatus({
        workspaceId: foundingWorkspaceId,
        threadId: thread.id,
        status: 'open',
        now: TaskFixtures.after(60),
      });
      expect(reopened).toMatchObject({ status: 'open', answeredAt: null });
    });
  }

  private static keepsThreadsApart(world: () => TaskWorld): void {
    it("does not show or change one workspace's thread for another", async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const workspaceId = taskIds.otherWorkspace;
      const threadId = thread.id;

      expect(thread.workspaceId).toBe(foundingWorkspaceId);
      expect(await world().threads.find({ workspaceId, threadId })).toBeNull();
      expect(await world().threads.list({ workspaceId })).toEqual([]);
      expect(
        await world().threads.setStatus({
          workspaceId,
          threadId,
          status: 'answered',
          now: TaskFixtures.after(1),
        }),
      ).toBeNull();
      expect(
        await world().threads.find({
          workspaceId: foundingWorkspaceId,
          threadId,
        }),
      ).toEqual(thread);
    });
  }

  private static listsAWholeWorkspace(world: () => TaskWorld): void {
    it('lists every member’s threads of one workspace, and none of another', async () => {
      const titles = async (workspaceId: string) =>
        (await world().threads.list({ workspaceId })).map(
          (thread) => thread.title,
        );
      await world().threads.insert({
        thread: TaskFixtures.thread({ title: 'Ada’s' }),
        now: TaskFixtures.after(0),
      });
      await world().threads.insert({
        thread: TaskFixtures.thread({
          title: 'Grace’s',
          ownerUserId: taskIds.grace,
        }),
        now: TaskFixtures.after(1),
      });
      await world().threads.insert({
        thread: TaskFixtures.thread({
          title: 'Elsewhere',
          workspaceId: taskIds.otherWorkspace,
        }),
        now: TaskFixtures.after(2),
      });

      expect(await titles(foundingWorkspaceId)).toEqual(['Grace’s', 'Ada’s']);
      expect(await titles(taskIds.otherWorkspace)).toEqual(['Elsewhere']);
    });
  }

  private static refusesToDeleteAThreadStarter(world: () => TaskWorld): void {
    it('refuses to delete a person who started a thread, and keeps it', async () => {
      const mine = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });

      await expect(world().removeUser(taskIds.ada)).rejects.toMatchObject({
        cause: { constraint: 'research_thread_owner_user_id_user_id_fk' },
      });

      await expect(
        world().threads.find({
          workspaceId: foundingWorkspaceId,
          threadId: mine.id,
        }),
      ).resolves.toEqual(mine);
    });
  }
}
