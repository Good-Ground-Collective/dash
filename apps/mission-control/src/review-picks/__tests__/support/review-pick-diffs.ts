import type {
  PullRequestDiff,
  PullRequestDiffFile,
  PullRequestDiffHunk,
  PullRequestDiffLine,
} from '@dash/integrations-core';

/** Builds small diffs for acme-labs/storefront. */
export class ReviewPickDiffs {
  static line(
    text: string,
    kind: PullRequestDiffLine['kind'] = 'added',
  ): PullRequestDiffLine {
    return {
      kind,
      text,
      oldLine: kind === 'added' ? null : 1,
      newLine: kind === 'removed' ? null : 1,
    };
  }

  static hunk(
    props: Partial<PullRequestDiffHunk> & { path?: string } = {},
  ): PullRequestDiffHunk {
    const lines = props.lines ?? [ReviewPickDiffs.line('const total = 0;')];
    const newStart = props.newStart ?? 10;
    const newLines = props.newLines ?? lines.length;
    return {
      id: `${props.path ?? 'src/cart.ts'}@-${newStart},${newLines}+${newStart},${newLines}`,
      header: `@@ -${newStart},${newLines} +${newStart},${newLines} @@`,
      section: '',
      oldStart: newStart,
      oldLines: newLines,
      newStart,
      newLines,
      lines,
      ...props,
    };
  }

  static file(path: string, hunks: PullRequestDiffHunk[]): PullRequestDiffFile {
    return {
      path,
      previousPath: null,
      status: 'modified',
      additions: 1,
      deletions: 0,
      patch: hunks.length === 0 ? 'absent' : 'present',
      hunks,
    };
  }

  static diff(
    files: PullRequestDiffFile[],
    props: Partial<PullRequestDiff> = {},
  ): PullRequestDiff {
    return {
      headSha: 'abc123',
      files,
      truncated: false,
      bytes: 100,
      maxBytes: 120_000,
      ...props,
    };
  }

  static twoFiles(): PullRequestDiff {
    return ReviewPickDiffs.diff([
      ReviewPickDiffs.file('src/cart.ts', [
        ReviewPickDiffs.hunk({ path: 'src/cart.ts', newStart: 10 }),
        ReviewPickDiffs.hunk({ path: 'src/cart.ts', newStart: 40 }),
      ]),
      ReviewPickDiffs.file('logo.png', []),
      ReviewPickDiffs.file('src/checkout.ts', [
        ReviewPickDiffs.hunk({ path: 'src/checkout.ts', newStart: 5 }),
      ]),
    ]);
  }
}
