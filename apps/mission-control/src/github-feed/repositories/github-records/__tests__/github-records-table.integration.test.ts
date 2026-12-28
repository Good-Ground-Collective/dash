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
  fixedNow,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import {
  later,
  merged,
} from '#src/github-feed/repositories/github-records/__tests__/support/github-record-writer-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_github_records_table',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordWriter default branches the token could not read',
  () => {
    const reason = 'GitHub refused to show this repository to your token.';

    class Unreadable {
      static async write(props: { reason: string | null; at: Date }) {
        await GithubRecordsDatabase.required(store).writer.replace({
          workspaceId: foundingWorkspaceId,
          connectionId: ownedId,
          viewerLogin: 'ada',
          truncated: false,
          defaultBranchNotice:
            props.reason === null ? null : 'Dash reads at most 30 here.',
          releaseReads: [],
          records: {
            ...merged,
            repositories: merged.repositories.map((repository) => ({
              ...repository,
              defaultBranchUnreadableReason: props.reason,
            })),
          },
          syncedAt: props.at,
        });
        const [owned] = await GithubRecordsDatabase.required(
          store,
        ).reader.recordsFor({ workspaceId: foundingWorkspaceId });
        return owned;
      }
    }

    it('stores why a repository could not be read, with what the read says of its reach, and clears both on a later read that could', async () => {
      const refused = await Unreadable.write({ reason, at: fixedNow });
      const read = await Unreadable.write({ reason: null, at: later });

      expect(refused?.records.repositories[0]).toMatchObject({
        defaultBranchUnreadableReason: reason,
      });
      expect(refused?.defaultBranchNotice).toBe('Dash reads at most 30 here.');
      expect(read?.records.repositories[0]?.defaultBranchUnreadableReason).toBe(
        null,
      );
      expect(read?.defaultBranchNotice).toBeNull();
    });
  },
);
