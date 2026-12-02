import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import {
  MentionsDatabase,
  mentionConnections,
  mentionPeople,
} from '#src/mentions/__tests__/support/mentions-database.ts';
import { SyntheticMentions } from '#src/mentions/__tests__/support/synthetic-mentions.ts';

const databaseUrl = inject('databaseUrl');
let store: MentionsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MentionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.addJiraSite({
    id: mentionConnections.jiraSite,
    connectedBy: mentionPeople.ada,
    accountId: 'acct-ada',
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionRepository keeping',
  () => {
    it('keeps a mention whole, with its author, link and time, and gives it back', async () => {
      const { mentions } = MentionsDatabase.required(store);

      const stored = await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [SyntheticMentions.jira()],
      });

      expect(stored).toBe(1);
      expect(
        await mentions.forUser({ userId: mentionPeople.ada }),
      ).toMatchObject([
        {
          userId: mentionPeople.ada,
          connectionId: mentionConnections.jiraSite,
          provider: 'jira',
          externalId: 'example.atlassian.net/comment/1',
          url: 'https://example.atlassian.net/browse/DL-10?focusedCommentId=1',
          kind: 'comment',
          author: {
            handle: 'acct-grace',
            name: 'Grace Example',
            accountType: 'atlassian',
          },
          text: '@Ada Example is this ready?',
          subject: 'DL-10 Synthetic task',
          mentionedAt: new Date('2026-12-01T11:00:00.000Z'),
        },
      ]);
    });

    it('keeps a mention once per person and provider id, however often it is stored', async () => {
      const { mentions } = MentionsDatabase.required(store);
      const mention = SyntheticMentions.jira();

      const first = await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [mention],
      });
      const again = await mentions.store({
        userId: mentionPeople.ada,
        connectionId: null,
        mentions: [mention, SyntheticMentions.jira({ externalId: 'other/1' })],
      });

      expect([first, again]).toEqual([1, 1]);
      expect(
        await mentions.forUser({ userId: mentionPeople.ada }),
      ).toHaveLength(2);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionRepository editing',
  () => {
    it('overwrites the text and moment of a mention edited since, and has it judged again', async () => {
      const { mentions, database } = MentionsDatabase.required(store);
      await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [SyntheticMentions.jira({ text: '@Ada Example FYI' })],
      });
      await database.orm
        .update(mentionTable)
        .set({ classifiedAt: new Date('2026-12-01T11:30:00.000Z') });

      const stored = await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [
          SyntheticMentions.jira({
            text: '@Ada Example is this ready?',
            createdAt: '2026-12-01T11:45:00.000Z',
          }),
        ],
      });

      expect(stored).toBe(0);
      expect(
        await mentions.forUser({ userId: mentionPeople.ada }),
      ).toMatchObject([
        {
          text: '@Ada Example is this ready?',
          mentionedAt: new Date('2026-12-01T11:45:00.000Z'),
          classifiedAt: null,
        },
      ]);
    });

    it('leaves a judged mention judged when its text has not changed', async () => {
      const { mentions, database } = MentionsDatabase.required(store);
      const mention = SyntheticMentions.jira();
      await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [mention],
      });
      const judged = new Date('2026-12-01T11:30:00.000Z');
      await database.orm.update(mentionTable).set({ classifiedAt: judged });

      await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [mention, mention],
      });

      expect(
        await mentions.forUser({ userId: mentionPeople.ada }),
      ).toMatchObject([{ classifiedAt: judged }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionRepository forgetting',
  () => {
    it('deletes the rows it is told to forget and leaves the person other mentions', async () => {
      const { mentions } = MentionsDatabase.required(store);
      await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [
          SyntheticMentions.jira(),
          SyntheticMentions.jira({ externalId: 'other/1' }),
        ],
      });

      const forgotten = await mentions.forget({
        userId: mentionPeople.ada,
        provider: 'jira',
        externalIds: ['example.atlassian.net/comment/1'],
      });

      expect(forgotten).toEqual(['example.atlassian.net/comment/1']);
      expect(
        (await mentions.forUser({ userId: mentionPeople.ada })).map(
          ({ externalId }) => externalId,
        ),
      ).toEqual(['other/1']);
    });

    it('leaves another person the same comment', async () => {
      const { mentions } = MentionsDatabase.required(store);
      const mention = SyntheticMentions.github();
      for (const userId of [mentionPeople.ada, mentionPeople.grace]) {
        await mentions.store({
          userId,
          connectionId: null,
          mentions: [mention],
        });
      }

      await mentions.forget({
        userId: mentionPeople.ada,
        provider: 'github',
        externalIds: [mention.externalId],
      });

      expect(
        await mentions.forUser({ userId: mentionPeople.grace }),
      ).toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionRepository holders',
  () => {
    it('lists who holds each of the provider ids asked about', async () => {
      const { mentions } = MentionsDatabase.required(store);
      const mention = SyntheticMentions.github();
      for (const userId of [mentionPeople.ada, mentionPeople.grace]) {
        await mentions.store({
          userId,
          connectionId: null,
          mentions: [mention],
        });
      }

      const holders = await mentions.holders({
        provider: 'github',
        externalIds: [mention.externalId, 'unheld'],
      });

      expect(holders.map(({ userId }) => userId).sort()).toEqual(
        [mentionPeople.ada, mentionPeople.grace].sort(),
      );
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionRepository reading',
  () => {
    it('keeps the same comment for each person it names', async () => {
      const { mentions } = MentionsDatabase.required(store);
      const mention = SyntheticMentions.github();

      await mentions.store({
        userId: mentionPeople.ada,
        connectionId: null,
        mentions: [mention],
      });
      await mentions.store({
        userId: mentionPeople.grace,
        connectionId: null,
        mentions: [mention],
      });

      expect(
        await mentions.forUser({ userId: mentionPeople.ada }),
      ).toHaveLength(1);
      expect(
        await mentions.forUser({ userId: mentionPeople.grace }),
      ).toHaveLength(1);
    });

    it('lists the newest mention first', async () => {
      const { mentions } = MentionsDatabase.required(store);

      await mentions.store({
        userId: mentionPeople.ada,
        connectionId: null,
        mentions: [
          SyntheticMentions.github({
            externalId: 'older',
            createdAt: '2026-12-01T08:00:00.000Z',
          }),
          SyntheticMentions.github({
            externalId: 'newer',
            createdAt: '2026-12-01T10:00:00.000Z',
          }),
        ],
      });

      expect(
        (await mentions.forUser({ userId: mentionPeople.ada })).map(
          ({ externalId }) => externalId,
        ),
      ).toEqual(['newer', 'older']);
    });

    it('removes what was read through a connection when the connection goes', async () => {
      const { mentions, database } = MentionsDatabase.required(store);
      await mentions.store({
        userId: mentionPeople.ada,
        connectionId: mentionConnections.jiraSite,
        mentions: [SyntheticMentions.jira()],
      });

      await database.orm
        .delete(connectionTable)
        .where(eq(connectionTable.id, mentionConnections.jiraSite));

      expect(await mentions.forUser({ userId: mentionPeople.ada })).toEqual([]);
    });
  },
);
