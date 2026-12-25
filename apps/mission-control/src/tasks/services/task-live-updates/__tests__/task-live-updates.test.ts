import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { describe, expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';

describe('PublishedTaskLiveUpdates', () => {
  const start = () => {
    const world = new TaskServicesWorld();
    const liveEvents = new InProcessLiveEvents();
    const graceHeard: LiveEvent[] = [];
    const adaHeard: LiveEvent[] = [];
    liveEvents.subscribe((event) => {
      const audience = event.audience;
      if (audience.kind === 'person' && audience.userId === taskIds.grace) {
        graceHeard.push(event);
      }
      if (audience.kind === 'person' && audience.userId === taskIds.ada) {
        adaHeard.push(event);
      }
    });
    world.changes.listen(new PublishedTaskLiveUpdates({ liveEvents }));
    return { world, graceHeard, adaHeard };
  };

  it('tells the owner of the task and the thread, with ids and states only', async () => {
    const { world, adaHeard } = start();

    const { thread, task } = await world.queue.create({
      ownerUserId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      question: 'A private question',
      benchId: taskIds.deskBench,
    });

    expect(adaHeard).toEqual([
      {
        type: 'task.updated',
        audience: { kind: 'person', userId: taskIds.ada },
        data: { taskId: task.id, threadId: thread.id, state: 'queued' },
      },
      {
        type: 'task.thread-updated',
        audience: { kind: 'person', userId: taskIds.ada },
        data: { threadId: thread.id, status: 'open', objectiveId: null },
      },
    ]);
    expect(JSON.stringify(adaHeard)).not.toContain('A private question');
  });

  it("does not tell another person's stream", async () => {
    const { world, graceHeard } = start();

    await world.queue.create({
      ownerUserId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      question: 'Which queue?',
      benchId: taskIds.deskBench,
    });

    expect(graceHeard).toEqual([]);
  });
});
