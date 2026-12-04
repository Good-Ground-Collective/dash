import type {
  PullRequestDiff,
  PullRequestDiffFile,
  PullRequestDiffHunk,
} from '@dash/integrations-core';

/** The hunk a ref stands for, with the file it belongs to. */
export interface ReviewPickRefTarget {
  file: PullRequestDiffFile;
  hunk: PullRequestDiffHunk;
}

/** What the model reads, and the table that turns the refs in its answer back into hunks. */
export interface ReviewPickModelInput {
  text: string;
  refs: Map<string, ReviewPickRefTarget>;
}

/** Turns a pull request's diff into the text the model reads, with a short ref for each hunk so its answer is a lookup, not a quotation. */
export class ReviewPickInput {
  /**
   * Refs run `h1`, `h2`, … across files in diff order, and files with no hunks are left out.
   * The pull request's title and the diff are untrusted text, so the whole of it is JSON inside
   * a `<diff>` tag with `<` and `>` escaped as JSON unicode escapes, which keeps a hunk holding
   * `</diff>` from closing the tag early and still parses to the same data.
   */
  static from(props: {
    pull: { title: string; repository: string };
    diff: PullRequestDiff;
  }): ReviewPickModelInput {
    const { pull, diff } = props;
    const refs = new Map<string, ReviewPickRefTarget>();
    const hunks = diff.files.flatMap((file) =>
      file.hunks.map((hunk) => {
        const ref = `h${refs.size + 1}`;
        refs.set(ref, { file, hunk });
        return {
          ref,
          path: file.path,
          status: file.status,
          header: hunk.header,
          lines: hunk.lines.map(({ kind, text }) => ({ kind, text })),
        };
      }),
    );

    const json = JSON.stringify({
      title: pull.title,
      repository: pull.repository,
      truncated: diff.truncated,
      hunks,
    })
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e');

    return { text: `<diff>\n${json}\n</diff>`, refs };
  }
}
