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
      connectionId: mentionConnections.githubGuest,
      attemptedAt: earlier,
      truncated: false,
    });

    const listed = await targets.targets({ limit: 10 });

    expect(listed).toEqual([
      {
        connectionId: mentionConnections.jiraSite,
        provider: 'jira',
        connectedBy: mentionPeople.ada,
        handle: 'acct-ada',
        lastAttemptedAt: null,
        lastSyncedAt: null,
      },
      {
        connectionId: mentionConnections.githubGuest,
        provider: 'github',
        connectedBy: mentionPeople.ada,
        handle: 'ada-example',
        lastAttemptedAt: earlier,
        lastSyncedAt: earlier,
      },
    ]);
  });

  it('caps the list and can name one connection', async () => {
    const { targets } = MentionsDatabase.required(store);

    expect(await targets.targets({ limit: 1 })).toHaveLength(1);
    expect(
      await targets.targets({
        connectionId: mentionConnections.githubGuest,
        limit: 10,
      }),
    ).toMatchObject([{ connectionId: mentionConnections.githubGuest }]);
  });

  it('keeps when a read last finished through a failure, which only notes when it was tried', async () => {
    const { targets } = MentionsDatabase.required(store);
    await targets.recordSuccess({
      connectionId: mentionConnections.jiraSite,
      attemptedAt: earlier,
      truncated: true,
    });

    await targets.recordFailure({
      connectionId: mentionConnections.jiraSite,
      attemptedAt: later,
      error: 'Jira answered 500.',
    });

    expect(
      await targets.targets({
        connectionId: mentionConnections.jiraSite,
        limit: 1,
      }),
    ).toMatchObject([{ lastAttemptedAt: later, lastSyncedAt: earlier }]);
  });
});
