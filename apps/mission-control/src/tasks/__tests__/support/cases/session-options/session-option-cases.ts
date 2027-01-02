import { expect, it } from 'vitest';

import {
  founding,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';

const first: SessionOptions = {
  models: [
    {
      id: 'opus',
      resolvedModel: 'claude-opus-5-5',
      name: 'Opus',
      effortLevels: ['low', 'max'],
    },
  ],
  commands: [
    {
      name: 'review',
      description: 'Reviews the change',
      argumentHint: '[pr]',
      aliases: ['r'],
    },
  ],
  currentModel: 'claude-opus-5-5',
};

const second: SessionOptions = {
  models: [],
  commands: [],
  currentModel: null,
};

/** What every store of session option reports does. */
export class SessionOptionCases {
  static define(world: () => TaskWorld): void {
    it('keeps only the latest report of a chat', async () => {
      const task = await TaskQueueing.queue(world(), { kind: 'chat' });
      const chat = { ...founding, taskId: task.id };

      await world().sessionOptions.store({
        ...chat,
        options: first,
        now: new Date('2027-01-01T10:00:00.000Z'),
      });
      await expect(world().sessionOptions.find(chat)).resolves.toEqual({
        ...first,
        reportedAt: '2027-01-01T10:00:00.000Z',
      });

      await world().sessionOptions.store({
        ...chat,
        options: second,
        now: new Date('2027-01-01T11:00:00.000Z'),
      });
      await expect(world().sessionOptions.find(chat)).resolves.toEqual({
        ...second,
        reportedAt: '2027-01-01T11:00:00.000Z',
      });
    });

    it('answers nothing for a chat with no report, or from another workspace', async () => {
      const task = await TaskQueueing.queue(world(), { kind: 'chat' });
      const chat = { ...founding, taskId: task.id };
      await expect(world().sessionOptions.find(chat)).resolves.toBeNull();

      await world().sessionOptions.store({
        ...chat,
        options: first,
        now: new Date(),
      });

      await expect(
        world().sessionOptions.find({
          workspaceId: taskIds.otherWorkspace,
          taskId: task.id,
        }),
      ).resolves.toBeNull();
    });
  }
}
