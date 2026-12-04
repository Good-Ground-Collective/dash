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
  /** True when the diff was cut at the reader or whole hunks were left out to fit the byte cap. */
  truncated: boolean;
  refs: Map<string, ReviewPickRefTarget>;
}

/** Turns a pull request's diff into the text the model reads, with a short ref for each hunk so its answer is a lookup, not a quotation. */
export class ReviewPickInput {
  /**
   * Refs run `h1`, `h2`, … across files in diff order, and files with no hunks are left out.
   * The pull request's title and the diff are untrusted text, so the whole of it is JSON inside
   * a `<diff>` tag with `<` and `>` escaped as JSON unicode escapes, which keeps a hunk holding
   * `</diff>` from closing the tag early and still parses to the same data. The whole string,
   * escapes and framing included, stays within `maxBytes`: when the hunks do not fit, whole hunks
   * are left off the end, so every ref returned is for a hunk the model saw.
   */
  static from(props: {
    pull: { title: string; repository: string };
    diff: PullRequestDiff;
    maxBytes: number;
  }): ReviewPickModelInput {
    const { pull, diff, maxBytes } = props;
    const all = diff.files.flatMap((file) =>
      file.hunks.map((hunk) => ({ file, hunk })),
    );

    const encode = (count: number, truncated: boolean): string =>
      ReviewPickInput.encode({
        pull,
        truncated,
        included: all.slice(0, count),
      });
    const fits = (count: number): boolean =>
      Buffer.byteLength(
        encode(count, diff.truncated || count < all.length),
        'utf8',
      ) <= maxBytes;

    let low = 0;
    let high = all.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(middle)) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    const truncated = diff.truncated || low < all.length;
    const refs = new Map<string, ReviewPickRefTarget>();
    all.slice(0, low).forEach((target, index) => {
      refs.set(`h${index + 1}`, target);
    });
    return { text: encode(low, truncated), truncated, refs };
  }

  private static encode(props: {
    pull: { title: string; repository: string };
    truncated: boolean;
    included: ReviewPickRefTarget[];
  }): string {
    const hunks = props.included.map(({ file, hunk }, index) => ({
      ref: `h${index + 1}`,
      path: file.path,
      status: file.status,
      header: hunk.header,
      lines: hunk.lines.map(({ kind, text }) => ({ kind, text })),
    }));
    const json = JSON.stringify({
      title: props.pull.title,
      repository: props.pull.repository,
      truncated: props.truncated,
      hunks,
    })
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e');
    return `<diff>\n${json}\n</diff>`;
  }
}
