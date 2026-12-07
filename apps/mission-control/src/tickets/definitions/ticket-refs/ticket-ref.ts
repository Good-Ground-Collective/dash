import { z } from 'zod';

const githubIssueUrlSchema = z
  .string()
  .regex(
    /^https?:\/\/(?:www\.)?github\.com\/[^/?#]+\/[^/?#]+\/issues\/\d+\/?(?:[?#].*)?$/iu,
  )
  .transform((url) => {
    const [owner, repository, , number] = new URL(url).pathname
      .slice(1)
      .split('/');
    return `${owner}/${repository}#${number}`.toLowerCase();
  });

const githubShorthandSchema = z
  .string()
  .regex(/^[\w.-]+\/[\w.-]+#\d+$/u)
  .transform((reference) => reference.toLowerCase());

const jiraBrowseUrlSchema = z
  .string()
  .regex(
    /^https?:\/\/[^/?#]+\/browse\/[A-Za-z][A-Za-z0-9_]*-\d+\/?(?:[?#].*)?$/u,
  )
  .transform((url) => {
    const { host, pathname } = new URL(url);
    const key = pathname.split('/')[2] ?? '';
    return `${host.toLowerCase()}/browse/${key.toUpperCase()}`;
  });

const ticketRefSchema = z.union([
  githubIssueUrlSchema,
  githubShorthandSchema,
  jiraBrowseUrlSchema,
]);

const githubIssueLabelPattern =
  /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/iu;

const githubRefPattern = /^(.+)#(\d+)$/u;

const likeSpecialCharacters = /[\\%_]/gu;

const likeEndings = ['', '/%', '?%', '#%'] as const;

const jiraKeyPattern = /\/browse\/([A-Za-z][A-Za-z0-9_]*-\d+)/u;

/**
 * One ticket as artifacts, questions and trackers each write it, brought to a single form so
 * they can be matched: `owner/repo#N` for a GitHub issue and `<site>/browse/<KEY>` for a Jira
 * issue. A reference that names neither, such as a bare `#12`, has no ticket to match.
 */
export class TicketRef {
  /** The form `text` matches by, or `null` when it names no ticket Dash can place. */
  static of(text: string | null | undefined): string | null {
    if (text === null || text === undefined) {
      return null;
    }
    const parsed = ticketRefSchema.safeParse(text.trim());
    return parsed.success ? parsed.data : null;
  }

  /** The ticket as a person reads it: `owner/repo#N` for a GitHub issue and the key for a Jira issue. */
  static label(url: string): string {
    const github = githubIssueLabelPattern.exec(url);
    if (github !== null) {
      return `${github[1] ?? ''}/${github[2] ?? ''}#${github[3] ?? ''}`;
    }
    const jira = jiraKeyPattern.exec(url);
    return jira?.[1]?.toUpperCase() ?? url;
  }

  /**
   * `ILIKE` patterns that every written form of the tickets `refs` matches: the shorthand and the
   * issue URL of a GitHub issue, and `/browse/<KEY>` for a Jira issue, leaving its site to the
   * exact match because `new URL` rewrites a site (a default port, an international name) in ways
   * a pattern can't follow. A pattern is anchored after the number or key, so `acme/app#12` never
   * matches `acme/app#123`. Match them against the ticket
   * with its trailing whitespace removed, as `TicketRef.of` trims it; `TicketRef.matching` is still
   * the exact match.
   */
  static likePatterns(refs: Iterable<string>): string[] {
    const patterns = new Set<string>();
    for (const ref of refs) {
      const github = githubRefPattern.exec(ref);
      const forms =
        github === null
          ? [ref.slice(ref.indexOf('/browse/'))]
          : [
              `${github[1] ?? ''}#${github[2] ?? ''}`,
              `${github[1] ?? ''}/issues/${github[2] ?? ''}`,
            ];
      for (const form of forms) {
        for (const ending of likeEndings) {
          patterns.add(
            `%${form.replace(likeSpecialCharacters, '\\$&')}${ending}`,
          );
        }
      }
    }
    return [...patterns];
  }

  /** The items whose `ticket` is one of `refs`, in their order, each with the form it matched by. */
  static matching<T extends { ticket: string | null }>(
    items: readonly T[],
    refs: ReadonlySet<string>,
  ): (T & { ref: string })[] {
    return items.flatMap((item) => {
      const ref = TicketRef.of(item.ticket);
      return ref !== null && refs.has(ref) ? [{ ...item, ref }] : [];
    });
  }
}
