import { describe, expect, it } from 'vitest';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import { githubActivityQueries } from '#src/contracts/github-activity-queries.ts';
import { GithubActivityRecords } from '#src/contracts/github-activity-records.ts';
import {
  githubDefaultBranchNodeSchema,
  githubPullRequestNodeSchema,
  githubReleasesNodeSchema,
} from '#src/contracts/github-activity-response.ts';

const { releasesNode, releaseNode, pullRequestNode } = ActivityNodes;

class Read {
  static of(releases: ReturnType<typeof releaseNode>[]) {
    const node = githubReleasesNodeSchema
      .unwrap()
      .parse(releasesNode({ fullName: 'acme/app', releases }));
    return GithubActivityRecords.releases(node);
  }
}

describe('GithubActivityRecords release reads', () => {
  it('asks for the ten newest releases of each repository, apart from the default branches', () => {
    expect(githubActivityQueries.defaultBranches(2)).not.toContain('releases');
    expect(githubActivityQueries.releases(2)).toContain('releases(first: 10,');
  });

  it('reports a repository whose releases were all returned as exhaustive, back to the oldest creation', () => {
    const { releaseRead } = Read.of([
      releaseNode({ id: 'REL_new', publishedAt: '2026-11-26T09:00:00Z' }),
      releaseNode({ id: 'REL_old', publishedAt: '2026-11-20T09:00:00Z' }),
      releaseNode({ id: 'REL_draft', publishedAt: null, draft: true }),
    ]);

    expect(releaseRead).toEqual({
      repositoryId: 'R_acme/app',
      exhaustive: true,
      oldestCreatedAt: '2026-11-20T09:00:00Z',
      returnedIds: ['REL_new', 'REL_old', 'REL_draft'],
    });
  });

  it('reports a repository that filled the page as not exhaustive', () => {
    const { releaseRead } = Read.of(
      Array.from({ length: 10 }, (_, index) =>
        releaseNode({
          id: `REL_${index}`,
          publishedAt: `2026-11-26T0${index}:00:00Z`,
        }),
      ),
    );

    expect(releaseRead).toEqual({
      repositoryId: 'R_acme/app',
      exhaustive: false,
      oldestCreatedAt: '2026-11-26T00:00:00Z',
      returnedIds: Array.from({ length: 10 }, (_, index) => `REL_${index}`),
    });
  });

  it('uses the creation time of a draft when it is the oldest returned release', () => {
    const { releaseRead } = Read.of([
      releaseNode({ id: 'REL_draft', publishedAt: null, draft: true }),
    ]);

    expect(releaseRead.oldestCreatedAt).toBe('2026-11-27T00:00:00Z');
  });

  it('takes the oldest creation time even when publication order differs', () => {
    const { releases, releaseRead } = Read.of([
      releaseNode({
        id: 'REL_new',
        createdAt: '2026-11-25T00:00:00Z',
        publishedAt: '2026-11-25T01:00:00Z',
      }),
      releaseNode({
        id: 'REL_old',
        createdAt: '2026-11-20T00:00:00Z',
        publishedAt: '2026-11-26T01:00:00Z',
      }),
    ]);

    expect(releaseRead.oldestCreatedAt).toBe('2026-11-20T00:00:00Z');
    expect(releases[1]?.createdAt).toBe('2026-11-20T00:00:00Z');
  });
});

describe('GithubActivityRecords default branch checks', () => {
  const { defaultBranchNode, checkRunNode, statusContextNode } = ActivityNodes;

  const defaultBranch = (node: ReturnType<typeof defaultBranchNode>) =>
    GithubActivityRecords.defaultBranch(
      githubDefaultBranchNodeSchema.unwrap().parse(node),
    );

  it('reports the head, how its checks add up and every check, check runs and statuses alike', () => {
    const read = defaultBranch(
      defaultBranchNode({
        fullName: 'acme/app',
        rollup: {
          state: 'FAILURE',
          contexts: [
            checkRunNode({ name: 'build', workflowRunId: 77, jobId: 9001 }),
            statusContextNode({ context: 'legacy/ci', state: 'ERROR' }),
          ],
        },
      }),
    );

    expect(read.branch).toEqual({
      repositoryId: 'R_acme/app',
      branch: 'main',
      headSha: 'head-acme/app',
      state: 'failure',
      checksTruncated: false,
      passedWorkflows: [],
    });
    expect(read.checks).toEqual([
      {
        subjectKind: 'default_branch',
        subjectId: 'R_acme/app',
        headSha: 'head-acme/app',
        name: 'build',
        kind: 'check_run',
        app: 'github-actions',
        description: null,
        state: 'success',
        url: 'https://github.com/acme/app/runs/build',
        workflowRunId: 77,
        jobId: 9001,
      },
      expect.objectContaining({
        name: 'legacy/ci',
        kind: 'status',
        state: 'failure',
      }),
    ]);
  });
});

describe('GithubActivityRecords default branch check truncation', () => {
  const { defaultBranchNode, checkRunNode } = ActivityNodes;

  const defaultBranch = (node: ReturnType<typeof defaultBranchNode>) =>
    GithubActivityRecords.defaultBranch(
      githubDefaultBranchNodeSchema.unwrap().parse(node),
    );

  it('flags a head with more checks than the read returned', () => {
    const read = defaultBranch(
      defaultBranchNode({
        fullName: 'acme/app',
        rollup: {
          state: 'FAILURE',
          totalCount: 140,
          contexts: [checkRunNode({ name: 'build' })],
        },
      }),
    );

    expect(read.branch?.checksTruncated).toBe(true);
    expect(read.checks).toHaveLength(1);
  });

  it('asks GitHub how many checks the head has', () => {
    expect(githubActivityQueries.defaultBranches(1)).toContain(
      'totalCount nodes',
    );
  });
});

describe('GithubActivityRecords default branches without checks', () => {
  const { defaultBranchNode } = ActivityNodes;

  const defaultBranch = (node: ReturnType<typeof defaultBranchNode>) =>
    GithubActivityRecords.defaultBranch(
      githubDefaultBranchNodeSchema.unwrap().parse(node),
    );

  it('reports a null state and no checks for a head whose rollup is missing', () => {
    const read = defaultBranch(
      defaultBranchNode({ fullName: 'acme/app', rollup: null }),
    );

    expect(read.branch).toMatchObject({
      headSha: 'head-acme/app',
      state: null,
    });
    expect(read.checks).toEqual([]);
  });

  it('reports no default branch for a repository without a head', () => {
    const read = defaultBranch({
      ...ActivityNodes.repositoryNode({ fullName: 'acme/app' }),
      defaultBranchRef: null,
    });

    expect(read.branch).toBeNull();
    expect(read.checks).toEqual([]);
  });
});

describe('GithubActivityRecords pull request checks', () => {
  const { pullRequestNode, checkRunNode, statusContextNode } = ActivityNodes;

  it('keeps only the failing checks of a pull request head', () => {
    const node = githubPullRequestNodeSchema.parse(
      pullRequestNode({
        number: 2,
        contexts: [
          checkRunNode({ name: 'build' }),
          checkRunNode({ name: 'lint', conclusion: 'FAILURE' }),
          checkRunNode({
            name: 'slow',
            status: 'IN_PROGRESS',
            conclusion: null,
          }),
          statusContextNode({ context: 'legacy/ci', state: 'FAILURE' }),
        ],
      }),
    );

    expect(
      GithubActivityRecords.pullRequestFailingChecks(node).map(
        ({ subjectKind, subjectId, headSha, name }) => ({
          subjectKind,
          subjectId,
          headSha,
          name,
        }),
      ),
    ).toEqual([
      {
        subjectKind: 'pull_request',
        subjectId: 'PR_acme/app_2',
        headSha: 'sha2',
        name: 'lint',
      },
      {
        subjectKind: 'pull_request',
        subjectId: 'PR_acme/app_2',
        headSha: 'sha2',
        name: 'legacy/ci',
      },
    ]);
  });

  it('names no check of a pull request whose query counted them only', () => {
    const node = githubPullRequestNodeSchema.parse(
      pullRequestNode({ number: 1 }),
    );

    expect(GithubActivityRecords.pullRequestFailingChecks(node)).toEqual([]);
    expect(GithubActivityRecords.pullRequest(node).checks).toEqual({
      state: 'failure',
      success: 4,
      failure: 2,
      pending: 2,
    });
  });
});

describe('GithubActivityRecords pull request age and merge state', () => {
  it('carries when the pull request was opened and GitHub’s merge state lowercased', () => {
    const record = GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse(
        pullRequestNode({ number: 1, mergeStateStatus: 'HAS_HOOKS' }),
      ),
    );

    expect(record).toMatchObject({
      createdAt: '2026-11-20T08:00:00Z',
      mergeState: 'has_hooks',
    });
  });

  it('keeps no merge state when GitHub returns none', () => {
    const record = GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse(
        pullRequestNode({ number: 1, mergeStateStatus: null }),
      ),
    );

    expect(record.mergeState).toBeNull();
  });

  it('asks the search for both fields', () => {
    expect(githubActivityQueries.search).toContain('createdAt');
    expect(githubActivityQueries.search).toContain('mergeStateStatus');
  });

  it('names the issues a pull request closes, with the repository each is in', () => {
    const record = GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse(
        pullRequestNode({
          number: 1,
          mergedAt: '2026-11-26T09:00:00Z',
          closes: [
            { fullName: 'acme/app', number: 7 },
            { fullName: 'acme/docs', number: 12 },
          ],
        }),
      ),
    );

    expect(record.closingIssues).toEqual([
      { repository: 'acme/app', number: 7 },
      { repository: 'acme/docs', number: 12 },
    ]);
  });

  it('lists no closing issues for a pull request read without them', () => {
    const record = GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse(pullRequestNode({ number: 1 })),
    );

    expect(record.closingIssues).toEqual([]);
  });
});
