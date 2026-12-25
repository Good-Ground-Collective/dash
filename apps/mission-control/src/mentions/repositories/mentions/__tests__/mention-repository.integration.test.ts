import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  MentionsDatabase,
  mentionConnections,
  mentionPeople,
} from '#src/mentions/__tests__/support/mentions-database.ts';
import { SyntheticMentions } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: MentionsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MentionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_repository_workspaces',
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
  'DrizzleMentionRepository workspaces',
  () => {
    it('keeps a comment read in two workspaces once in each, and reads and forgets each alone', async () => {
      const database = MentionsDatabase.required(store);
      const { mentions } = database;
      const workspaceId = await database.addWorkspace({
        memberOf: mentionPeople.ada,
      });
      const mention = SyntheticMentions.github();
      const here = {
        userId: mentionPeople.ada,
        workspaceId: foundingWorkspaceId,
      };
      const there = { userId: mentionPeople.ada, workspaceId };

      for (const owner of [here, there]) {
        expect(
          await mentions.store({
            ...owner,
            connectionId: null,
            mentions: [mention],
          }),
        ).toBe(1);
      }
      await mentions.forget({
        ...here,
        provider: 'github',
        externalIds: [mention.externalId],
      });

      expect(await mentions.forUser(here)).toEqual([]);
      expect(await mentions.forUser(there)).toMatchObject([{ workspaceId }]);
      expect(
        await mentions.holders({
          workspaceId: foundingWorkspaceId,
          provider: 'github',
          externalIds: [mention.externalId],
        }),
      ).toEqual([]);
      expect(
        await mentions.heldBy({
          ...here,
          provider: 'github',
          externalId: mention.externalId,
        }),
      ).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionRepository context and connections across workspaces',
  () => {
    it('gives no earlier text from another workspace as context', async () => {
      const database = MentionsDatabase.required(store);
      const { mentions } = database;
      const workspaceId = await database.addWorkspace({
        memberOf: mentionPeople.ada,
      });
      await mentions.store({
        userId: mentionPeople.ada,
        workspaceId,
        connectionId: null,
        mentions: [SyntheticMentions.jira()],
      });
      const asked = {
        userId: mentionPeople.ada,
        subject: SyntheticMentions.jira().subject,
        before: new Date('2026-12-02T00:00:00.000Z'),
        excluding: crypto.randomUUID(),
      };

      expect(
        await mentions.earlierOnSubject({
          ...asked,
          workspaceId: foundingWorkspaceId,
        }),
      ).toBeNull();
      expect(await mentions.earlierOnSubject({ ...asked, workspaceId })).toBe(
        SyntheticMentions.jira().text,
      );
    });

    it('refuses a mention naming another workspace than its connection', async () => {
      const database = MentionsDatabase.required(store);
      const workspaceId = await database.addWorkspace();

      await expect(
        database.mentions.store({
          userId: mentionPeople.ada,
          workspaceId,
          connectionId: mentionConnections.jiraSite,
          mentions: [SyntheticMentions.jira()],
        }),
      ).rejects.toMatchObject({
        cause: { constraint: 'mention_connection_workspace_fk' },
      });
    });
  },
);
