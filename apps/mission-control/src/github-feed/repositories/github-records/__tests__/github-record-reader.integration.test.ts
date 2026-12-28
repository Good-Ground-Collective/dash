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
  adaId,
  fixedNow,
  graceId,
  graceWorkspaceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import {
  GithubRecordWriterFixtures,
  later,
  merged,
} from '#src/github-feed/repositories/github-records/__tests__/support/github-record-writer-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const botReview = {
  pullRequestNodeId: 'PR_1',
  reviewerLogin: 'acme-review-bot',
  headSha: 'sha1',
  state: 'approved',
  submittedAt: '2026-11-26T11:00:00.000Z',
} as const;

class Stored {
  static async write(props: { records: typeof merged; at: Date }) {
    const database = GithubRecordsDatabase.required(store);
    await database.writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      viewerLogin: 'ada',
      truncated: false,
      releaseReads: [],
      records: props.records,
      syncedAt: props.at,
    });
    return (await GithubRecordWriterFixtures.owned(database))?.records;
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_github_record_reader_review_bot',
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
  'DrizzleGithubRecordReader review bot reviews and pull request size',
  () => {
    it('stores the bot review and the size and reads them back', async () => {
      const [first, ...rest] = merged.pullRequests;
      const stored = await Stored.write({
        records: {
          ...merged,
          pullRequests: [
            { ...first!, additions: 12, deletions: 3, changedFiles: 2 },
            ...rest,
          ],
          reviewBotReviews: [botReview],
        },
        at: fixedNow,
      });

      expect(stored?.reviewBotReviews).toEqual([botReview]);
      expect(
        stored?.pullRequests.find(({ nodeId }) => nodeId === first!.nodeId),
      ).toMatchObject({ additions: 12, deletions: 3, changedFiles: 2 });
    });

    it('keeps the latest review of each bot on the same pull request', async () => {
      const second = { ...botReview, reviewerLogin: 'octo-review-bot' };
      const stored = await Stored.write({
        records: { ...merged, reviewBotReviews: [botReview, second] },
        at: fixedNow,
      });

      expect(
        stored?.reviewBotReviews.map(({ reviewerLogin }) => reviewerLogin),
      ).toEqual(expect.arrayContaining(['acme-review-bot', 'octo-review-bot']));
      expect(stored?.reviewBotReviews).toHaveLength(2);
    });

    it('replaces a bot review left on a newer head and prunes one the read no longer reports', async () => {
      await Stored.write({
        records: { ...merged, reviewBotReviews: [botReview] },
        at: fixedNow,
      });
      const replaced = await Stored.write({
        records: {
          ...merged,
          reviewBotReviews: [{ ...botReview, headSha: 'sha9' }],
        },
        at: later,
      });
      const pruned = await Stored.write({
        records: { ...merged, reviewBotReviews: [] },
        at: new Date(later.getTime() + 15 * 60_000),
      });

      expect(replaced?.reviewBotReviews.map(({ headSha }) => headSha)).toEqual([
        'sha9',
      ]);
      expect(pruned?.reviewBotReviews).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader pull request author kind',
  () => {
    it('stores whether the author is a bot and reads it back', async () => {
      const [first, ...rest] = merged.pullRequests;
      const stored = await Stored.write({
        records: {
          ...merged,
          pullRequests: [{ ...first!, authorIsBot: true }, ...rest],
        },
        at: fixedNow,
      });

      expect(
        stored?.pullRequests.find(({ nodeId }) => nodeId === first!.nodeId),
      ).toMatchObject({ authorIsBot: true });
      expect(
        stored?.pullRequests
          .filter(({ nodeId }) => nodeId !== first!.nodeId)
          .every(({ authorIsBot }) => !authorIsBot),
      ).toBe(true);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader unreadable checks',
  () => {
    it('stores whether a pull request’s checks were unreadable and reads it back', async () => {
      const [first, ...rest] = merged.pullRequests;
      const stored = await Stored.write({
        records: {
          ...merged,
          pullRequests: [{ ...first!, checksUnreadable: true }, ...rest],
        },
        at: fixedNow,
      });

      expect(
        stored?.pullRequests.find(({ nodeId }) => nodeId === first!.nodeId),
      ).toMatchObject({ checksUnreadable: true });
      expect(
        stored?.pullRequests
          .filter(({ nodeId }) => nodeId !== first!.nodeId)
          .every(({ checksUnreadable }) => !checksUnreadable),
      ).toBe(true);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader review requested pull requests',
  () => {
    it('lists the open pull requests the viewer is asked to review, and not ones that are closed or merged', async () => {
      const [requested] = merged.pullRequests;
      const closed = {
        ...requested!,
        nodeId: 'PR_closed',
        number: 90,
        state: 'closed',
      } as const;
      await Stored.write({
        records: {
          ...merged,
          pullRequests: [...merged.pullRequests, closed],
          assignments: [
            ...merged.assignments,
            {
              subjectNodeId: closed.nodeId,
              subjectKind: 'pull_request',
              login: 'ada',
              role: 'review_requested',
            },
          ],
        },
        at: fixedNow,
      });
      const database = GithubRecordsDatabase.required(store);

      const ids = await database.reader.reviewRequestedPullRequestIds({
        workspaceId: foundingWorkspaceId,
        connectionId: ownedId,
      });

      const openRequested = merged.assignments
        .filter(({ role }) => role === 'review_requested')
        .map(({ subjectNodeId }) => subjectNodeId)
        .filter((nodeId) =>
          merged.pullRequests.some(
            (pull) => pull.nodeId === nodeId && pull.state === 'open',
          ),
        )
        .toSorted();
      expect(openRequested.length).toBeGreaterThan(0);
      expect(ids).toEqual(openRequested);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubRecordReader records of a workspace',
  () => {
    it('lists every connection of the workspace with who made it, and none of another workspace’s', async () => {
      const database = GithubRecordsDatabase.required(store);
      await database.addGrace();
      const colleagues = await database.addGracesConnection();
      const elsewhere = await database.addGracesConnection({ elsewhere: true });

      const founding = await database.reader.recordsFor({
        workspaceId: foundingWorkspaceId,
      });
      const other = await database.reader.recordsFor({
        workspaceId: graceWorkspaceId,
      });

      expect(
        Object.fromEntries(
          founding.map((read) => [read.connectionId, read.connectedBy]),
        ),
      ).toEqual({ [ownedId]: adaId, [guestId]: adaId, [colleagues]: graceId });
      expect(other.map(({ connectionId }) => connectionId)).toEqual([
        elsewhere,
      ]);
    });
  },
);
