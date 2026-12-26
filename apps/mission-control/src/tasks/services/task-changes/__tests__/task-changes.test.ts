import { describe, expect, it } from 'vitest';

import { RecordedTaskChanges } from '#src/tasks/__tests__/support/services/recorded-task-changes.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

class FailingListener {
  changed(): Promise<void> {
    return Promise.reject(new Error('The listener broke'));
  }

  ended(): Promise<void> {
    return Promise.reject(new Error('The listener broke'));
  }
}

describe('ListenedTaskChanges', () => {
  it('tells every listener, and a listener that fails does not stop the rest or the caller', async () => {
    const world = new InMemoryTaskWorld();
    const task = await TaskQueueing.queue(world);
    const thread = await world.threads.find({
      workspaceId: foundingWorkspaceId,
      threadId: task.threadId,
    });
    if (thread === null) {
      throw new TypeError('The task has no thread.');
    }
    const heard = new RecordedTaskChanges();
    const changes = new ListenedTaskChanges();
    changes.listen(new FailingListener());
    changes.listen(heard);

    await changes.changed(task, thread);
    await changes.ended(task);

    expect(heard.changes).toEqual([
      { taskId: task.id, state: 'queued', threadStatus: 'open' },
    ]);
    expect(heard.endings).toEqual([{ taskId: task.id, state: 'queued' }]);
  });
});
