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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: MentionsDatabase | undefined;

const earlier = new Date('2026-12-01T09:00:00.000Z');
const later = new Date('2026-12-01T09:10:00.000Z');

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MentionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_sync_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.addGithubGuest({
    id: mentionConnections.githubGuest,
    connectedBy: mentionPeople.ada,
    viewerLogin: 'ada-example',
  });
  await store?.addJiraSite({
    id: mentionConnections.jiraSite,
    connectedBy: mentionPeople.ada,
    accountId: 'acct-ada',
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleMentionSyncRepository', () => {
  it('lists each guest connection with what the provider calls its owner, never tried first', async () => {
    const { targets } = MentionsDatabase.required(store);
    await targets.recordSuccess({
      workspaceId: foundingWorkspaceId,
      connectionId: mentionConnections.githubGuest,
      attemptedAt: earlier,
      syncedThrough: earlier,
      truncated: false,
      windowStartedAt: null,
    });

    const listed = await targets.targets({
      providers: ['github', 'jira'],
      limit: 10,
    });

    expect(listed).toEqual([
      {
        connectionId: mentionConnections.jiraSite,
        workspaceId: foundingWorkspaceId,
        provider: 'jira',
        connectedBy: mentionPeople.ada,
        handle: 'acct-ada',
        lastAttemptedAt: null,
        lastSyncedAt: null,
        windowStartedAt: null,
      },
      {
        connectionId: mentionConnections.githubGuest,
        workspaceId: foundingWorkspaceId,
        provider: 'github',
        connectedBy: mentionPeople.ada,
        handle: 'ada-example',
        lastAttemptedAt: earlier,
        lastSyncedAt: earlier,
        windowStartedAt: null,
      },
    ]);
  });

  it('caps the list and can name one connection', async () => {
    const { targets } = MentionsDatabase.required(store);

    expect(
      await targets.targets({ providers: ['github', 'jira'], limit: 1 }),
    ).toHaveLength(1);
    expect(
      await targets.targets({
        connectionId: mentionConnections.githubGuest,
        providers: ['github', 'jira'],
        limit: 10,
      }),
    ).toMatchObject([{ connectionId: mentionConnections.githubGuest }]);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionSyncRepository failures',
  () => {
    it('keeps when a read last finished through a failure, which only notes when it was tried', async () => {
      const { targets } = MentionsDatabase.required(store);
      await targets.recordSuccess({
        workspaceId: foundingWorkspaceId,
        connectionId: mentionConnections.jiraSite,
        attemptedAt: earlier,
        syncedThrough: earlier,
        truncated: true,
        windowStartedAt: null,
      });

      await targets.recordFailure({
        workspaceId: foundingWorkspaceId,
        connectionId: mentionConnections.jiraSite,
        attemptedAt: later,
        error: 'Jira answered 500.',
      });

      expect(
        await targets.targets({
          connectionId: mentionConnections.jiraSite,
          providers: ['github', 'jira'],
          limit: 1,
        }),
      ).toMatchObject([{ lastAttemptedAt: later, lastSyncedAt: earlier }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionSyncRepository recording',
  () => {
    it('keeps the moment a cut-short read stopped at, apart from when it was tried', async () => {
      const { targets } = MentionsDatabase.required(store);

      await targets.recordSuccess({
        workspaceId: foundingWorkspaceId,
        connectionId: mentionConnections.jiraSite,
        attemptedAt: later,
        syncedThrough: earlier,
        truncated: true,
        windowStartedAt: null,
      });
      await targets.recordSuccess({
        workspaceId: foundingWorkspaceId,
        connectionId: mentionConnections.jiraSite,
        attemptedAt: later,
        syncedThrough: null,
        truncated: true,
        windowStartedAt: null,
      });

      expect(
        await targets.targets({
          connectionId: mentionConnections.jiraSite,
          providers: ['jira'],
          limit: 1,
        }),
      ).toMatchObject([{ lastAttemptedAt: later, lastSyncedAt: earlier }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionSyncRepository windows and listing',
  () => {
    it('keeps where a cut-short read began until a read completes', async () => {
      const { targets } = MentionsDatabase.required(store);
      const props = {
        workspaceId: foundingWorkspaceId,
        connectionId: mentionConnections.jiraSite,
        attemptedAt: later,
        syncedThrough: earlier,
      };
      const windowOf = async () =>
        (
          await targets.targets({
            connectionId: mentionConnections.jiraSite,
            providers: ['jira'],
            limit: 1,
          })
        ).map(({ windowStartedAt }) => windowStartedAt);

      await targets.recordSuccess({
        ...props,
        truncated: true,
        windowStartedAt: earlier,
      });
      const cutShort = await windowOf();
      await targets.recordSuccess({
        ...props,
        truncated: false,
        windowStartedAt: null,
      });

      expect([cutShort, await windowOf()]).toEqual([[earlier], [null]]);
    });

    it('lists only the providers asked for, before the cap is applied', async () => {
      const { targets } = MentionsDatabase.required(store);

      const listed = await targets.targets({ providers: ['github'], limit: 1 });

      expect(listed).toMatchObject([
        { connectionId: mentionConnections.githubGuest },
      ]);
    });

    it('moves a connection that was passed over behind those not yet tried', async () => {
      const { targets } = MentionsDatabase.required(store);
      await targets.recordSkip({
        workspaceId: foundingWorkspaceId,
        connectionId: mentionConnections.jiraSite,
        attemptedAt: later,
      });

      const listed = await targets.targets({
        providers: ['github', 'jira'],
        limit: 10,
      });

      expect(listed.map(({ connectionId }) => connectionId)).toEqual([
        mentionConnections.githubGuest,
        mentionConnections.jiraSite,
      ]);
      expect(listed[1]).toMatchObject({
        lastAttemptedAt: later,
        lastSyncedAt: null,
        windowStartedAt: null,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionSyncRepository workspaces',
  () => {
    it('names each target the workspace of its connection', async () => {
      const database = MentionsDatabase.required(store);
      const workspaceId = await database.addWorkspace({
        memberOf: mentionPeople.grace,
      });
      await database.addJiraSite({
        id: mentionConnections.graceJiraSite,
        workspaceId,
        connectedBy: mentionPeople.grace,
        accountId: 'acct-grace',
      });

      expect(
        await database.targets.targets({
          connectionId: mentionConnections.graceJiraSite,
          providers: ['jira'],
          limit: 1,
        }),
      ).toMatchObject([{ workspaceId }]);
    });

    it('passes over a connection whose connector has left its workspace, before the cap is applied', async () => {
      const database = MentionsDatabase.required(store);
      await database.addJiraSite({
        id: mentionConnections.graceJiraSite,
        connectedBy: mentionPeople.grace,
        accountId: 'acct-grace',
      });
      await database.targets.recordSkip({
        workspaceId: foundingWorkspaceId,
        connectionId: mentionConnections.graceJiraSite,
        attemptedAt: later,
      });

      await database.addWorkspace({ memberOf: mentionPeople.ada, only: true });

      expect(
        await database.targets.targets({
          providers: ['github', 'jira'],
          limit: 1,
        }),
      ).toMatchObject([{ connectionId: mentionConnections.graceJiraSite }]);
      expect(
        await database.targets.targets({
          connectionId: mentionConnections.githubGuest,
          providers: ['github', 'jira'],
          limit: 1,
        }),
      ).toEqual([]);
    });
  },
);
