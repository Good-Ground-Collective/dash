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
