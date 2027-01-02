import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  founding,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';
import { sessionCommandsMax } from '#src/tasks/definitions/session-options/session-option-limits.ts';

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
      const { chat, claim } = await SessionOptionCases.claimedChat(world());

      await world().sessionOptions.store({
        ...claim,
        options: first,
        now: new Date('2027-01-01T10:00:00.000Z'),
      });
      await expect(world().sessionOptions.find(chat)).resolves.toEqual({
        ...first,
        reportedAt: '2027-01-01T10:00:00.000Z',
      });

      await world().sessionOptions.store({
        ...claim,
        options: second,
        now: new Date('2027-01-01T11:00:00.000Z'),
      });
      await expect(world().sessionOptions.find(chat)).resolves.toEqual({
        ...second,
        reportedAt: '2027-01-01T11:00:00.000Z',
      });
    });

    it('answers nothing for a chat with no report, or from another workspace', async () => {
      const { chat, claim } = await SessionOptionCases.claimedChat(world());
      await expect(world().sessionOptions.find(chat)).resolves.toBeNull();

      await world().sessionOptions.store({
        ...claim,
        options: first,
        now: new Date(),
      });

      await expect(
        world().sessionOptions.find({
          workspaceId: taskIds.otherWorkspace,
          taskId: chat.taskId,
        }),
      ).resolves.toBeNull();
    });

    SessionOptionCases.defineClaims(world);
  }

  private static defineClaims(world: () => TaskWorld): void {
    it('takes no report under a claim that does not hold the chat', async () => {
      const { chat, claim } = await SessionOptionCases.claimedChat(world());
      const now = new Date('2027-01-01T10:00:00.000Z');
      await world().sessionOptions.store({ ...claim, options: first, now });

      await expect(
        world().sessionOptions.store({
          ...claim,
          claimId: randomUUID(),
          options: second,
          now: new Date(),
        }),
      ).resolves.toBe(false);
      await world().tasks.applyUpdate({
        ...claim,
        state: 'resumable',
        sessionId: 'session',
        now: new Date(),
      });
      await expect(
        world().sessionOptions.store({
          ...claim,
          options: second,
          now: new Date(),
        }),
      ).resolves.toBe(false);

      await expect(world().sessionOptions.find(chat)).resolves.toEqual({
        ...first,
        reportedAt: now.toISOString(),
      });
    });

    it('reads back a stored report that is over the limits of a new one', async () => {
      const { chat, claim } = await SessionOptionCases.claimedChat(world());
      const options: SessionOptions = {
        ...second,
        commands: Array.from(
          { length: sessionCommandsMax + 1 },
          (_, index) => ({
            name: `c${index}`,
            description: '',
            argumentHint: '',
            aliases: [],
          }),
        ),
      };
      const now = new Date('2027-01-01T10:00:00.000Z');

      await world().sessionOptions.store({ ...claim, options, now });

      await expect(world().sessionOptions.find(chat)).resolves.toEqual({
        ...options,
        reportedAt: now.toISOString(),
      });
    });
  }

  private static async claimedChat(world: TaskWorld) {
    const task = await TaskQueueing.claimed(world, {
      now: new Date(),
      kind: 'chat',
    });
    const chat = { ...founding, taskId: task.id };
    return { chat, claim: { ...chat, claimId: TaskQueueing.claimIdOf(task) } };
  }
}
