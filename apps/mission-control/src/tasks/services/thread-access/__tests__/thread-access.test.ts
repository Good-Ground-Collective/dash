import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { ResearchThread } from '#src/tasks/contracts/task.ts';
import { ThreadNotFoundError } from '#src/tasks/errors.ts';
import { StoredThreadAccess } from '#src/tasks/services/thread-access/thread-access.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let world: InMemoryTaskWorld;
let access: StoredThreadAccess;
let thread: ResearchThread;
beforeEach(async () => {
  world = new InMemoryTaskWorld();
  access = new StoredThreadAccess({ threads: world.threads });
  thread = await world.threads.insert({
    thread: TaskFixtures.thread(),
    now: TaskFixtures.after(0),
  });
});

describe('StoredThreadAccess', () => {
  it('gives the thread to its workspace and no other', async () => {
    await expect(
      access.require({ workspaceId: foundingWorkspaceId, threadId: thread.id }),
    ).resolves.toEqual(thread);
    await expect(
      access.require({
        workspaceId: taskIds.otherWorkspace,
        threadId: thread.id,
      }),
    ).rejects.toThrow(ThreadNotFoundError);
  });

  it('opens an answered thread again', async () => {
    await world.threads.setStatus({
      workspaceId: foundingWorkspaceId,
      threadId: thread.id,
      status: 'answered',
      now: TaskFixtures.after(1),
    });
    const answered = await access.require({
      workspaceId: foundingWorkspaceId,
      threadId: thread.id,
    });

    await access.reopen({ thread: answered, now: TaskFixtures.after(2) });

    await expect(
      access.require({ workspaceId: foundingWorkspaceId, threadId: thread.id }),
    ).resolves.toMatchObject({
      status: 'open',
      answeredAt: null,
    });
  });
});
