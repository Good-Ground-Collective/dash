import type {
  PullRequestDiffHunk,
  PullRequestDiffLine,
} from '@dash/integrations-core';

const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/su;

/** Splits the `patch` GitHub gives for one file, which holds hunks and no file headers, into hunks with ids. */
export class GithubPullDiffHunks {
  /** An omitted count in a range means 1. The `\ No newline at end of file` marker is dropped, and text before the first hunk header is ignored. */
  static parse(props: { path: string; patch: string }): PullRequestDiffHunk[] {
    const hunks: PullRequestDiffHunk[] = [];
    let oldLine = 0;
    let newLine = 0;

    for (const text of props.patch.split(/\r?\n/u)) {
      const header = hunkHeader.exec(text);
      if (header !== null) {
        const hunk = GithubPullDiffHunks.hunk({
          path: props.path,
          text,
          header,
        });
        hunks.push(hunk);
        oldLine = hunk.oldStart;
        newLine = hunk.newStart;
        continue;
      }

      const line = GithubPullDiffHunks.line({ text, oldLine, newLine });
      const current = hunks.at(-1);
      if (current === undefined || line === null) {
        continue;
      }
      current.lines.push(line);
      oldLine += line.kind === 'added' ? 0 : 1;
      newLine += line.kind === 'removed' ? 0 : 1;
    }
    return hunks;
  }

  private static hunk(props: {
    path: string;
    text: string;
    header: RegExpExecArray;
  }): PullRequestDiffHunk {
    const [, oldStart, oldLines, newStart, newLines, section] = props.header;
    const range = {
      oldStart: Number(oldStart),
      oldLines: oldLines === undefined ? 1 : Number(oldLines),
      newStart: Number(newStart),
      newLines: newLines === undefined ? 1 : Number(newLines),
    };
    return {
      id: `${props.path}@-${String(range.oldStart)},${String(range.oldLines)}+${String(range.newStart)},${String(range.newLines)}`,
      header: props.text,
      section: section ?? '',
      ...range,
      lines: [],
    };
  }

  private static line(props: {
    text: string;
    oldLine: number;
    newLine: number;
  }): PullRequestDiffLine | null {
    const { text, oldLine, newLine } = props;
    const body = text.slice(1);
    if (text.startsWith('+')) {
      return { kind: 'added', text: body, oldLine: null, newLine };
    }
    if (text.startsWith('-')) {
      return { kind: 'removed', text: body, oldLine, newLine: null };
    }
    if (text.startsWith(' ')) {
      return { kind: 'context', text: body, oldLine, newLine };
    }
    return null;
  }
}
