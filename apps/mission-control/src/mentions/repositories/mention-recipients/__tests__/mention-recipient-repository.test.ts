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
  mentionPeople,
} from '#src/mentions/__tests__/support/mentions-database.ts';

const databaseUrl = inject('databaseUrl');
let store: MentionsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MentionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_recipient_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.linkGithub({ userId: mentionPeople.ada, login: 'Ada-Example' });
  await store?.linkGithub({
    userId: mentionPeople.grace,
    login: 'grace-example',
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionRecipientRepository',
  () => {
    it('finds the people whose linked GitHub account has a login, without regard to case', async () => {
      const { people } = MentionsDatabase.required(store);

      expect(
        await people.githubPeople({
          logins: ['ada-example', 'stranger-example'],
        }),
      ).toEqual([{ userId: mentionPeople.ada, login: 'Ada-Example' }]);
    });

    it('finds no one for no logins', async () => {
      const { people } = MentionsDatabase.required(store);

      expect(await people.githubPeople({ logins: [] })).toEqual([]);
    });

    it('finds the linked GitHub account of each of the Dash people asked for', async () => {
      const { people } = MentionsDatabase.required(store);

      expect(
        await people.githubPeopleOf({ userIds: [mentionPeople.ada] }),
      ).toEqual([{ userId: mentionPeople.ada, login: 'Ada-Example' }]);
    });

    it('finds only the asked-for people who have a linked GitHub account', async () => {
      const { people } = MentionsDatabase.required(store);
      const unlinked = '00000000-0000-4000-8000-0000000000a3';
      await store?.linkAccount({
        userId: mentionPeople.ada,
        provider: 'jira',
        login: 'ada-jira',
      });

      expect(
        await people.githubPeopleOf({
          userIds: [mentionPeople.ada, unlinked],
        }),
      ).toEqual([{ userId: mentionPeople.ada, login: 'Ada-Example' }]);
    });

    it('finds no one for no Dash people', async () => {
      const { people } = MentionsDatabase.required(store);

      expect(await people.githubPeopleOf({ userIds: [] })).toEqual([]);
    });
  },
);
