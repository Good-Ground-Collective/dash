import { describe, expect, it } from 'vitest';

import { GithubPullDiffRecords } from '#src/contracts/github-pull-diff/github-pull-diff-records.ts';
import type { GithubPullFile } from '#src/contracts/github-pull-diff/github-pull-files-response.ts';

class Listing {
  static patchOf(size: number): string {
    return `@@ -1 +1 @@\n-${'a'.repeat(size - 16)}\n+b`;
  }

  static file(
    path: string,
    patch: string | null,
    overrides: Partial<GithubPullFile> = {},
  ): GithubPullFile {
    return {
      path,
      previousPath: null,
      status: 'modified',
      additions: 1,
      deletions: 1,
      patch,
      ...overrides,
    };
  }
}

const { patchOf, file } = Listing;

describe('GithubPullDiffRecords reading patches', () => {
  it('parses every patch that fits and reports the bytes kept', () => {
    const small = patchOf(30);

    const diff = GithubPullDiffRecords.diff({
      pages: [[file('a.ts', small), file('b.ts', small)]],
      maxBytes: 100,
    });

    expect(diff).toMatchObject({ truncated: false, bytes: 60, maxBytes: 100 });
    expect(diff.files.map(({ patch }) => patch)).toEqual([
      'present',
      'present',
    ]);
    expect(diff.files[0]?.hunks).toHaveLength(1);
  });

  it('marks a file without a patch absent, keeping its metadata', () => {
    const diff = GithubPullDiffRecords.diff({
      pages: [
        [
          file('logo.png', null, {
            status: 'renamed',
            previousPath: 'old.png',
            additions: 0,
            deletions: 0,
          }),
        ],
      ],
      maxBytes: 100,
    });

    expect(diff.files).toEqual([
      {
        path: 'logo.png',
        previousPath: 'old.png',
        status: 'renamed',
        additions: 0,
        deletions: 0,
        patch: 'absent',
        hunks: [],
      },
    ]);
    expect(diff.truncated).toBe(false);
  });
});

describe('GithubPullDiffRecords cap', () => {
  it('cuts the first patch that passes the cap and every patch after it, keeping their metadata', () => {
    const diff = GithubPullDiffRecords.diff({
      pages: [
        [file('a.ts', patchOf(40)), file('b.ts', patchOf(40))],
        [file('c.ts', patchOf(20)), file('d.bin', null)],
      ],
      maxBytes: 70,
    });

    expect(diff.files.map(({ path, patch }) => [path, patch])).toEqual([
      ['a.ts', 'present'],
      ['b.ts', 'cut'],
      ['c.ts', 'cut'],
      ['d.bin', 'absent'],
    ]);
    expect(diff.files[1]).toMatchObject({
      additions: 1,
      deletions: 1,
      hunks: [],
    });
    expect(diff).toMatchObject({ truncated: true, bytes: 40 });
  });

  it('keeps a patch that exactly reaches the cap and never splits a hunk', () => {
    const exact = GithubPullDiffRecords.diff({
      pages: [[file('a.ts', patchOf(40))]],
      maxBytes: 40,
    });
    const over = GithubPullDiffRecords.diff({
      pages: [[file('a.ts', patchOf(40))]],
      maxBytes: 39,
    });

    expect(exact.files[0]?.patch).toBe('present');
    expect(over.files[0]).toMatchObject({ patch: 'cut', hunks: [] });
  });

  it('measures patches in bytes, not characters', () => {
    const diff = GithubPullDiffRecords.diff({
      pages: [[file('a.ts', '@@ -1 +1 @@\n-é\n+ü')]],
      maxBytes: 16,
    });

    expect(diff.files[0]?.patch).toBe('cut');
  });

  it('is truncated when GitHub’s limit of 3,000 files is reached', () => {
    const page = Array.from({ length: 100 }, (_, index) =>
      file(`f${String(index)}.bin`, null),
    );

    const diff = GithubPullDiffRecords.diff({
      pages: Array.from({ length: 30 }, () => page),
      maxBytes: 100,
    });

    expect(diff.truncated).toBe(true);
  });
});

describe('GithubPullDiffRecords truncated', () => {
  it('agrees with diff at the byte cap boundary', () => {
    const pages = [[file('a.ts', patchOf(40)), file('b.ts', null)]];

    for (const maxBytes of [39, 40, 41]) {
      expect(GithubPullDiffRecords.truncated({ pages, maxBytes })).toBe(
        GithubPullDiffRecords.diff({ pages, maxBytes }).truncated,
      );
    }
    expect(GithubPullDiffRecords.truncated({ pages, maxBytes: 40 })).toBe(
      false,
    );
    expect(GithubPullDiffRecords.truncated({ pages, maxBytes: 39 })).toBe(true);
  });

  it('counts a patch that pushes the total past the cap, and nothing for a missing patch', () => {
    const pages = [[file('a.ts', patchOf(30))], [file('b.ts', patchOf(30))]];

    expect(GithubPullDiffRecords.truncated({ pages, maxBytes: 59 })).toBe(true);
    expect(GithubPullDiffRecords.truncated({ pages, maxBytes: 60 })).toBe(
      false,
    );
  });

  it('agrees with diff at 3,000 files', () => {
    const page = Array.from({ length: 100 }, (_, index) =>
      file(`f${String(index)}.bin`, null),
    );

    for (const count of [29, 30]) {
      const pages = Array.from({ length: count }, () => page);
      expect(GithubPullDiffRecords.truncated({ pages, maxBytes: 100 })).toBe(
        GithubPullDiffRecords.diff({ pages, maxBytes: 100 }).truncated,
      );
    }
    expect(
      GithubPullDiffRecords.truncated({
        pages: Array.from({ length: 29 }, () => page),
        maxBytes: 100,
      }),
    ).toBe(false);
  });
});
