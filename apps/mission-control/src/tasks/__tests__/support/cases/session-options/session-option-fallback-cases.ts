import { expect, it } from 'vitest';

import { SessionOptionReports } from '#src/tasks/__tests__/support/chat/session-option-reports.ts';
import { SessionOptionChats } from '#src/tasks/__tests__/support/cases/session-options/session-option-chats.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';

const { grace, spareBench, deskBench } = taskIds;

interface Agents {
  one: string;
  other: string;
}

type Changes = (agents: Agents) => Partial<NewTask>;

const notComparable: [string, Changes, Changes][] = [
  ['on another bench', () => ({}), () => ({ benchId: spareBench })],
  [
    'run as an agent, for a chat with none',
    () => ({}),
    ({ one }) => ({ agentId: one }),
  ],
  [
    'run with no agent, for a chat run as one',
    ({ one }) => ({ agentId: one }),
    () => ({}),
  ],
  [
    'run as another agent',
    ({ one }) => ({ agentId: one }),
    ({ other }) => ({ agentId: other }),
  ],
  [
    'another person started, with no agent',
    () => ({}),
    () => ({ ownerUserId: grace }),
  ],
];

const early = new Date('2027-01-01T10:00:00.000Z');
const middle = new Date('2027-01-01T11:00:00.000Z');
const late = new Date('2027-01-01T12:00:00.000Z');

/** Which report a chat is offered when it has none of its own, and when it has one. */
export class SessionOptionFallbackCases {
  static define(world: () => TaskWorld): void {
    SessionOptionFallbackCases.defineComparability(world);
    SessionOptionFallbackCases.defineRepositories(world);
    SessionOptionFallbackCases.defineOwnReports(world);
  }

  private static offered(
    world: TaskWorld,
    chat: { workspaceId: string; taskId: string },
  ) {
    return SessionOptionReports.offered(world.sessionOptions, chat);
  }

  private static async agents(world: TaskWorld): Promise<Agents> {
    const one = await world.claudeTokens.addAgent();
    const other = await world.claudeTokens.addAgent();
    await world.claudeTokens.lend({ agentId: one });
    await world.claudeTokens.lend({ agentId: other });
    return { one, other };
  }

  private static defineComparability(world: () => TaskWorld): void {
    it.each(notComparable)(
      'offers nothing of a chat %s',
      async (_name, asking, reporting) => {
        const agents = await SessionOptionFallbackCases.agents(world());
        await SessionOptionChats.reported(world(), {
          options: SessionOptionChats.report('theirs'),
          changes: reporting(agents),
        });
        const chat = await SessionOptionChats.queued(world(), asking(agents));

        await expect(
          SessionOptionFallbackCases.offered(world(), chat),
        ).resolves.toEqual(SessionOptionReports.NOTHING);
      },
    );

    it('offers the lists of a chat another person started with the same agent', async () => {
      const { one } = await SessionOptionFallbackCases.agents(world());
      await world().claudeTokens.lend({ agentId: one, ownerUserId: grace });
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('theirs'),
        changes: { agentId: one, ownerUserId: grace },
      });
      const chat = await SessionOptionChats.queued(world(), { agentId: one });

      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual(SessionOptionChats.borrowed('theirs'));
    });

    it('offers the lists of the comparable report sent last, a replaced report included', async () => {
      const replaced = await SessionOptionChats.held(world());
      await world().sessionOptions.store({
        ...replaced,
        options: SessionOptionChats.report('first'),
        now: early,
      });
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('between'),
        at: middle,
      });
      await world().sessionOptions.store({
        ...replaced,
        options: SessionOptionChats.report('last'),
        now: late,
      });
      const chat = await SessionOptionChats.queued(world());
      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual(SessionOptionChats.borrowed('last'));
    });
  }

  private static defineRepositories(world: () => TaskWorld): void {
    it('offers the models, and no commands, of a chat in another repository', async () => {
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('elsewhere'),
        changes: { repository: 'acme/web' },
      });
      const chat = await SessionOptionChats.queued(world());

      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual({
        ...SessionOptionChats.borrowed('elsewhere'),
        commands: [],
      });
    });

    it('prefers a report of the same repository to a newer one of another', async () => {
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('here'),
        at: early,
      });
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('elsewhere'),
        at: late,
        changes: { repository: 'acme/web' },
      });
      const chat = await SessionOptionChats.queued(world());

      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual(SessionOptionChats.borrowed('here'));
    });

    it('takes two chats with no repository as being in the same one', async () => {
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('none'),
        changes: { repository: null },
      });
      const chat = await SessionOptionChats.queued(world(), {
        repository: null,
      });

      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual(SessionOptionChats.borrowed('none'));
    });
  }

  private static defineOwnReports(world: () => TaskWorld): void {
    it('offers a chat its own report over a newer comparable one', async () => {
      const chat = await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('own'),
        at: early,
      });
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('newer'),
        at: middle,
      });

      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual(SessionOptionChats.report('own'));
    });

    it('offers a chat its own empty lists over a comparable report', async () => {
      const empty = { models: [], commands: [], currentModel: null };
      const chat = await SessionOptionChats.reported(world(), {
        options: empty,
      });
      await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('newer'),
        at: late,
      });

      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual(empty);
    });

    it('still offers a chat its own report once its bench is removed, and a chat without one nothing', async () => {
      const chat = await SessionOptionChats.reported(world(), {
        options: SessionOptionChats.report('own'),
      });
      const other = await SessionOptionChats.queued(world());

      await world().removeBench(deskBench);

      await expect(
        SessionOptionFallbackCases.offered(world(), chat),
      ).resolves.toEqual(SessionOptionChats.report('own'));
      await expect(
        SessionOptionFallbackCases.offered(world(), other),
      ).resolves.toEqual(SessionOptionReports.NOTHING);
    });
  }
}
