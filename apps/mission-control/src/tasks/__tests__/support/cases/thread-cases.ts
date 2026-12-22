import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** Research threads: listing, answering, who can see them, and what happens to them with their owner. */
export class ThreadCases {
  static define(world: () => TaskWorld): void {
    ThreadCases.listsOwnThreadsNewestFirst(world);
    ThreadCases.listsAnObjectivesThreads(world);
    ThreadCases.answersAndReopens(world);
    ThreadCases.keepsThreadsApart(world);
    ThreadCases.deletesThreadsWithTheirOwner(world);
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
        threadId: first.id,
        now: TaskFixtures.after(20),
      });
      await world().threads.setStatus({
        ownerUserId: taskIds.ada,
        threadId: second.id,
        status: 'answered',
        now: TaskFixtures.after(5),
      });

      const all = await world().threads.list(taskIds.ada);
      expect(all.map((thread) => thread.title)).toEqual(['First', 'Second']);
      const open = await world().threads.list(taskIds.ada, 'open');
      expect(open.map((thread) => thread.title)).toEqual(['First']);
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

      const listed = await world().threads.listForObjective(taskIds.ada, '662');

      expect(listed.map((thread) => thread.title)).toEqual(['Newer', 'Older']);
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
        ownerUserId: taskIds.ada,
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
        ownerUserId: taskIds.ada,
        threadId: thread.id,
        status: 'open',
        now: TaskFixtures.after(60),
      });
      expect(reopened).toMatchObject({ status: 'open', answeredAt: null });
    });
  }

  private static keepsThreadsApart(world: () => TaskWorld): void {
    it("does not show or change one person's thread for another", async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });

      expect(await world().threads.find(taskIds.grace, thread.id)).toBeNull();
      expect(await world().threads.list(taskIds.grace)).toEqual([]);
      expect(
        await world().threads.setStatus({
          ownerUserId: taskIds.grace,
          threadId: thread.id,
          status: 'answered',
          now: TaskFixtures.after(1),
        }),
      ).toBeNull();
    });
  }

  private static deletesThreadsWithTheirOwner(world: () => TaskWorld): void {
    it("deletes a person's threads with them, and no one else's", async () => {
      const mine = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const theirs = await world().threads.insert({
        thread: TaskFixtures.thread({ ownerUserId: taskIds.grace }),
        now: TaskFixtures.after(0),
      });

      await world().removeUser(taskIds.ada);

      expect(await world().threads.find(taskIds.ada, mine.id)).toBeNull();
      expect(await world().threads.list(taskIds.ada)).toEqual([]);
      expect(
        await world().threads.find(taskIds.grace, theirs.id),
      ).not.toBeNull();
    });
  }
}
