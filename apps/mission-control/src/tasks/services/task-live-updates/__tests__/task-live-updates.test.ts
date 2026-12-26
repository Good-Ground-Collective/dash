import { afterEach, describe, expect, it } from 'vitest';

import {
  LiveHarness,
  type LiveReader,
} from '#src/live/__tests__/support/live-harness.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('PublishedTaskLiveUpdates', () => {
  const start = () => {
    const world = new TaskServicesWorld();
    const liveEvents = new InProcessLiveEvents();
    const heard: LiveEvent[] = [];
    liveEvents.subscribe((event) => heard.push(event));
    world.changes.listen(new PublishedTaskLiveUpdates({ liveEvents }));
    return { world, heard };
  };

  it('tells the workspace of the task and the thread, with ids and states only', async () => {
    const { world, heard } = start();
    const audience = { kind: 'workspace', workspaceId: foundingWorkspaceId };

    const { thread, task } = await world.queue.create({
      ownerUserId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      question: 'A private question',
      benchId: taskIds.deskBench,
    });

    expect(heard).toEqual([
      {
        type: 'task.updated',
        audience,
        data: { taskId: task.id, threadId: thread.id, state: 'queued' },
      },
      {
        type: 'task.thread-updated',
        audience,
        data: { threadId: thread.id, status: 'open', objectiveId: null },
      },
    ]);
    expect(JSON.stringify(heard)).not.toContain('A private question');
  });
});

describe('the event streams of a task’s changes', () => {
  let harness: LiveHarness;
  afterEach(async () => {
    await harness.app.close();
  });

  const eventNames = [
    'task.updated',
    'task.thread-updated',
    'task.transcript-updated',
    'task.text-delta',
  ];

  /** Every frame `reader` got up to a marker sent to `userId` alone. */
  const framesFor = async (reader: LiveReader, userId: string) => {
    harness.liveEvents.publish({
      type: 'briefing.ready',
      audience: { kind: 'person', userId },
      data: { id: 'marker' },
    });
    return LiveHarness.readThrough(reader, 'marker');
  };

  it('reach a second member’s stream, all four, and none of another workspace', async () => {
    harness = await LiveHarness.start();
    const updates = new PublishedTaskLiveUpdates({
      liveEvents: harness.liveEvents,
    });
    const services = new TaskServicesWorld();
    const { task, thread } = await services.queue.create({
      ownerUserId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      question: 'Which queue?',
      benchId: taskIds.deskBench,
    });
    const colleague = await harness.watch(harness.colleagueCookie);
    await harness.moveAdaToNewWorkspace();
    const elsewhere = await harness.watch(harness.cookie);

    await updates.changed(task, thread);
    updates.transcriptUpdated({ task, seq: 1 });
    updates.textDelta({ task, text: 'Looking' });

    const heard = await framesFor(
      colleague,
      harness.accounts.personIdOf({ email: 'linus@example.com' }),
    );
    const unheard = await framesFor(
      elsewhere,
      harness.accounts.personIdOf({ email: 'ada@example.com' }),
    );
    for (const name of eventNames) {
      expect(heard).toContain(`event: ${name}\n`);
      expect(unheard).not.toContain(`event: ${name}\n`);
    }
    await colleague.cancel();
    await elsewhere.cancel();
  });
});
