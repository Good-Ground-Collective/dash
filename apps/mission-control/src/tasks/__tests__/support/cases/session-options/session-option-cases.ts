import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import { SessionOptionReports } from '#src/tasks/__tests__/support/chat/session-option-reports.ts';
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
      await expect(SessionOptionCases.offered(world(), chat)).resolves.toEqual(
        first,
      );

      await world().sessionOptions.store({
        ...claim,
        options: second,
        now: new Date('2027-01-01T11:00:00.000Z'),
      });
      await expect(SessionOptionCases.offered(world(), chat)).resolves.toEqual(
        second,
      );
    });

    it('answers nothing for a chat with no report, or from another workspace', async () => {
      const { chat, claim } = await SessionOptionCases.claimedChat(world());
      await expect(SessionOptionCases.offered(world(), chat)).resolves.toEqual(
        SessionOptionReports.NOTHING,
      );

      await world().sessionOptions.store({
        ...claim,
        options: first,
        now: new Date(),
      });

      await expect(
        SessionOptionCases.offered(world(), {
          workspaceId: taskIds.otherWorkspace,
          taskId: chat.taskId,
        }),
      ).resolves.toEqual(SessionOptionReports.NOTHING);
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

      await expect(SessionOptionCases.offered(world(), chat)).resolves.toEqual(
        first,
      );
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

      await expect(SessionOptionCases.offered(world(), chat)).resolves.toEqual(
        options,
      );
    });
  }

  private static offered(
    world: TaskWorld,
    chat: { workspaceId: string; taskId: string },
  ) {
    return SessionOptionReports.offered(world.sessionOptions, chat);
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
