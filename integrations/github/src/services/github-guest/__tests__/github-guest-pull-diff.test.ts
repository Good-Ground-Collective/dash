import {
  PullRequestHeadMovedError,
  pullRequestDiffSchema,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  filesPath,
  GuestPullDiffFixture,
  guestDiffHeadSha,
  guestDiffToken,
  guestPullDiffRememberedAnswers,
  pullPath,
} from '#src/services/github-guest/__tests__/support/guest-pull-diff-fixture.ts';
import { guestRefusals } from '#src/services/github-guest/__tests__/support/guest-pull-details-fixture.ts';

const { binaryFile, file, files } = GuestPullDiffFixture;

describe('GithubGuestPullDiff reading', () => {
  it('reads files across pages in GitHub’s order, as hunks', async () => {
    const fixture = new GuestPullDiffFixture().pagedFiles(files(130));

    const result = pullRequestDiffSchema.parse(await fixture.read());

    expect(fixture.pagesRead()).toEqual(['1', '2']);
    expect(result.files).toHaveLength(130);
    expect(result.files[0]?.path).toBe('file-1.ts');
    expect(result.files[129]?.path).toBe('file-130.ts');
    expect(result.files[0]?.hunks[0]?.id).toBe('file-1.ts@-1,1+1,1');
    expect(result.truncated).toBe(false);
  });

  it('asks for a hundred files a page, as the token', async () => {
    const fixture = new GuestPullDiffFixture().pagedFiles(files(1));

    await fixture.read();

    const [call] = fixture.github.callsTo({ method: 'GET', path: filesPath });
    expect(call?.query.get('per_page')).toBe('100');
    expect(call?.authorization).toBe(`token ${guestDiffToken}`);
  });

  it('keeps a binary file without a patch as absent', async () => {
    const fixture = new GuestPullDiffFixture().pagedFiles([
      binaryFile('logo.png'),
    ]);

    const result = await fixture.read();

    expect(result.files).toEqual([
      {
        path: 'logo.png',
        previousPath: null,
        status: 'modified',
        additions: 0,
        deletions: 0,
        patch: 'absent',
        hunks: [],
      },
    ]);
  });

  it('keeps where a renamed file came from', async () => {
    const fixture = new GuestPullDiffFixture().pagedFiles([
      file('src/new.ts', {
        status: 'renamed',
        previous_filename: 'src/old.ts',
      }),
    ]);

    const result = await fixture.read();

    expect(result.files[0]).toMatchObject({
      path: 'src/new.ts',
      previousPath: 'src/old.ts',
      status: 'renamed',
      patch: 'present',
    });
  });
});

describe('GithubGuestPullDiff head', () => {
  it('reports the head commit of the pull request read, with GET only', async () => {
    const fixture = new GuestPullDiffFixture().pagedFiles(files(1));

    const result = await fixture.read();

    expect(result.headSha).toBe(guestDiffHeadSha);
    expect(
      fixture.github.callsTo({ method: 'GET', path: pullPath }),
    ).toHaveLength(2);
    expect(new Set(fixture.github.calls.map(({ method }) => method))).toEqual(
      new Set(['GET']),
    );
  });

  it('rejects when the head moved while the files were read', async () => {
    const fixture = new GuestPullDiffFixture()
      .pagedFiles(files(1))
      .moveHeadTo('feedfacecafe');

    await expect(fixture.read()).rejects.toBeInstanceOf(
      PullRequestHeadMovedError,
    );
  });
});

describe('GithubGuestPullDiff cap', () => {
  it('stops paging once a patch is cut and says it was truncated', async () => {
    const fixture = new GuestPullDiffFixture().pagedFiles(files(350));

    const result = await fixture.read(200);

    expect(fixture.pagesRead()).toEqual(['1']);
    expect(result.truncated).toBe(true);
    expect(result.bytes).toBeLessThanOrEqual(200);
    expect(result.files).toHaveLength(100);
    expect(result.files.at(-1)?.patch).toBe('cut');
  });

  it('reads no more than 30 pages and says it was truncated', async () => {
    const fixture = new GuestPullDiffFixture().pagedFiles(files(3500));

    const result = await fixture.read(10_000_000);

    expect(fixture.pagesRead()).toHaveLength(30);
    expect(result.files).toHaveLength(3000);
    expect(result.truncated).toBe(true);
  });
});

describe('GithubGuestPullDiff refusals', () => {
  it.each(guestRefusals)('rejects $name as $error.name', async (refusal) => {
    const fixture = new GuestPullDiffFixture().answer(refusal.reply);

    await expect(fixture.read()).rejects.toBeInstanceOf(refusal.error);
  });
});

describe('GithubGuestPullDiff remembered pages', () => {
  const otherConnection = '5b0e4d1c-0000-4000-8000-000000000002';

  it('keeps a full read of one pull request and no more', async () => {
    const reads = {
      maxEntries: guestPullDiffRememberedAnswers,
    };
    const first = new GuestPullDiffFixture(reads).pagedFiles(files(3000), true);
    await first.read(10_000_000);
    const filesRead = first.pagesRead().length;
    await first.read(10_000_000);
    const conditional = first.github
      .callsTo({ method: 'GET', path: filesPath })
      .filter(({ ifNoneMatch }) => ifNoneMatch !== null);

    expect(filesRead).toBe(30);
    expect(guestPullDiffRememberedAnswers).toBe(31);
    expect(conditional).toHaveLength(30);
  });

  it('forgets the oldest pages once another connection’s read fills the bound', async () => {
    const fixture = new GuestPullDiffFixture({
      maxEntries: guestPullDiffRememberedAnswers,
    }).pagedFiles(files(3000), true);
    await fixture.read(10_000_000);
    await fixture.readAs(otherConnection, 10_000_000);
    const before = fixture.github.callsTo({ method: 'GET', path: filesPath });

    await fixture.read(10_000_000);

    const again = fixture.github
      .callsTo({ method: 'GET', path: filesPath })
      .slice(before.length);
    expect(again).toHaveLength(30);
    expect(again.every(({ ifNoneMatch }) => ifNoneMatch === null)).toBe(true);
  });
});
