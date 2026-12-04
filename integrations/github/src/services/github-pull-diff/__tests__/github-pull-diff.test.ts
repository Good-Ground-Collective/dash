import {
  PullRequestForbiddenError,
  PullRequestHeadMovedError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  pullRequestDiffSchema,
} from '@dash/integrations-core';
import { describe, expect, it, vi } from 'vitest';

import { GithubPullDiffHunks } from '#src/contracts/github-pull-diff/github-pull-diff-hunks.ts';
import { FakeGithubPullFiles } from '#src/__tests__/support/pull-files/fake-github-pull-files.ts';

const query = {
  installationId: '42',
  repository: 'acme-labs/storefront',
  number: 7,
  maxBytes: 120_000,
};

describe('GithubPullDiff reading', () => {
  it('reads the files as hunks as the installation, a hundred to a page', async () => {
    const github = new FakeGithubPullFiles();

    const result = pullRequestDiffSchema.parse(await github.diff().read(query));

    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toMatchObject({
      path: 'src/app.ts',
      patch: 'present',
    });
    expect(result.files[0]?.hunks[0]?.id).toBe('src/app.ts@-1,1+1,1');
    expect(github.filesReads()).toEqual([
      {
        path: '/repos/acme-labs/storefront/pulls/7/files',
        page: '1',
        perPage: '100',
        authorization: 'token ghs_installation',
      },
    ]);
  });

  it('reports the head commit of the pull request read', async () => {
    const github = new FakeGithubPullFiles();
    github.headSha = '0ddba11c0ffee';

    const result = await github.diff().read(query);

    expect(result.headSha).toBe('0ddba11c0ffee');
    expect(github.calls.map(({ path }) => path)).toContain(
      '/repos/acme-labs/storefront/pulls/7',
    );
  });

  it('pages through every file while the cap allows', async () => {
    const github = new FakeGithubPullFiles();
    github.files = FakeGithubPullFiles.manyModifiedFiles(130);

    const result = await github.diff().read(query);

    expect(github.filesReads().map(({ page }) => page)).toEqual(['1', '2']);
    expect(result.files).toHaveLength(130);
    expect(result.truncated).toBe(false);
  });

  it('parses each patch once however many pages are read', async () => {
    const parse = vi.spyOn(GithubPullDiffHunks, 'parse');
    const github = new FakeGithubPullFiles();
    github.files = FakeGithubPullFiles.manyModifiedFiles(250);

    await github.diff().read(query);

    expect(github.filesReads()).toHaveLength(3);
    expect(parse).toHaveBeenCalledTimes(250);
    parse.mockRestore();
  });

  it('stops paging once the cap cuts a patch', async () => {
    const github = new FakeGithubPullFiles();
    github.files = FakeGithubPullFiles.manyModifiedFiles(250);

    const result = await github.diff().read({ ...query, maxBytes: 200 });

    expect(github.filesReads().map(({ page }) => page)).toEqual(['1']);
    expect(result.truncated).toBe(true);
    expect(result.files.at(-1)?.patch).toBe('cut');
  });
});

describe('GithubPullDiff head', () => {
  it('reads the head again after the files and finds it unchanged', async () => {
    const github = new FakeGithubPullFiles();

    const result = await github.diff().read(query);

    expect(result.headSha).toBe('a1b2c3d4e5f6');
    expect(
      github.calls.filter(
        ({ path }) => path === '/repos/acme-labs/storefront/pulls/7',
      ),
    ).toHaveLength(2);
  });

  it('rejects when the head moved while the files were read', async () => {
    const github = new FakeGithubPullFiles();
    github.movedHeadSha = 'feedfacecafe';

    await expect(github.diff().read(query)).rejects.toBeInstanceOf(
      PullRequestHeadMovedError,
    );
  });
});

describe('GithubPullDiff refusals', () => {
  it('rejects a 404 as a missing pull request', async () => {
    const github = new FakeGithubPullFiles().refuseWith({ status: 404 });

    await expect(github.diff().read(query)).rejects.toBeInstanceOf(
      PullRequestNotFoundError,
    );
  });

  it('rejects a 403 as the App lacking the permission', async () => {
    const github = new FakeGithubPullFiles().refuseWith({ status: 403 });

    await expect(github.diff().read(query)).rejects.toBeInstanceOf(
      PullRequestForbiddenError,
    );
  });

  it('rejects a spent budget as rate limiting, with when it ends', async () => {
    const github = new FakeGithubPullFiles().refuseWith({
      status: 403,
      headers: {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': '4102444800',
      },
    });

    await expect(github.diff().read(query)).rejects.toBeInstanceOf(
      PullRequestRateLimitedError,
    );
    await expect(github.diff().read(query)).rejects.toMatchObject({
      resetAt: new Date(4102444800 * 1000),
    });
  });
});
