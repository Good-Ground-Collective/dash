import {
  type Mention,
  type SiteMentionQuery,
  type SiteMentionReader,
  type SiteMentions,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  jiraFetchSchema,
  jiraSiteSchema,
} from '#src/contracts/jira-connection.ts';
import {
  type JiraMentionComment,
  type JiraMentionIssue,
  jiraMentionCommentPageSchema,
  jiraMentionIssuesSchema,
} from '#src/contracts/jira-mentions/jira-mention-response.ts';
import { JiraRetryAfter } from '#src/definitions/jira-retry-after/jira-retry-after.ts';
import { jiraErrorBodySchema } from '#src/contracts/jira-search-response.ts';
import {
  JiraAccessRefusedError,
  JiraRequestFailedError,
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';

/** Issues in one page of the search. */
const issuePageSize = 50;

/** The most pages of the search one read looks at, so one read is bounded however much was updated. */
const maxIssuePages = 5;

/** The most comments taken from one issue whose comments the search did not carry in full. */
const commentPageSize = 100;

/** Minutes added to the window so an issue updated as a read began is not missed to clock differences between Dash and Jira. */
const windowMarginMinutes = 5;

const httpJiraMentionReaderPropsSchema = z.object({
  fetch: jiraFetchSchema,
});

/**
 * Reads the comments that name an Atlassian account on the issues a site updated since a
 * moment. A search asks for each issue's summary and comments, oldest update first, a few
 * pages deep; when more was updated than that, the read says where the next one should start,
 * so the rest is reached in turn and never skipped. A read that continues one cut short
 * searches from `updatedFrom` with no clock margin, while `since` still decides which
 * comments are kept. A continued read always moves its resume point past `updatedFrom` by
 * at least a minute, the finest step a search can take, so a burst of updates cannot hold
 * the next read in place; issues updated within that minute that the read did not reach are
 * skipped. An issue whose comments did not all come with the search is asked for its
 * comments separately. Jira's own clock decides what "since" means, through a relative
 * window in the search, so the site's time zone never skews it. Read-only.
 */
export class HttpJiraMentionReader implements SiteMentionReader {
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof httpJiraMentionReaderPropsSchema> = {}) {
    this.fetcher = httpJiraMentionReaderPropsSchema.parse(props).fetch;
  }

  async read(query: SiteMentionQuery): Promise<SiteMentions> {
    const site = jiraSiteSchema.parse(query.site);
    const connection = {
      site,
      authorization: `Basic ${Buffer.from(`${query.email}:${query.token}`).toString('base64')}`,
    };
    const { issues, more } = await this.issues({
      connection,
      since: query.updatedFrom ?? query.since,
      margin: query.updatedFrom === undefined ? windowMarginMinutes : 0,
    });

    const mentions: Mention[] = [];
    for (const issue of issues) {
      const carried = issue.fields.comment;
      const comments =
        carried === null ||
        carried === undefined ||
        carried.total > carried.comments.length
          ? await this.comments({ connection, key: issue.key })
          : carried.comments;
      mentions.push(
        ...comments
          .filter(({ createdAt }) => createdAt >= query.since)
          .flatMap((comment) =>
            HttpJiraMentionReader.record({
              site,
              issue: { key: issue.key, summary: issue.fields.summary },
              comment,
              accountId: query.accountId,
            }),
          ),
      );
    }

    const last = issues.at(-1);
    return {
      mentions,
      truncated: more,
      resumeFrom:
        more && last !== undefined
          ? HttpJiraMentionReader.resumeFrom({
              updated: last.fields.updated,
              updatedFrom: query.updatedFrom,
            })
          : null,
    };
  }

  /** The issues updated since `since`, oldest update first, up to `maxIssuePages` pages. `more` is whether the site has more past them. */
  private async issues(props: {
    connection: { site: string; authorization: string };
    since: string;
    margin: number;
  }): Promise<{ issues: JiraMentionIssue[]; more: boolean }> {
    const issues: JiraMentionIssue[] = [];
    let nextPageToken: string | null | undefined;
    for (let pages = 0; pages < maxIssuePages; pages += 1) {
      const first = {
        jql: HttpJiraMentionReader.jql(props),
        fields: ['summary', 'comment', 'updated'],
        maxResults: issuePageSize,
      };
      const search =
        nextPageToken === undefined || nextPageToken === null
          ? first
          : { ...first, nextPageToken };
      const page = await this.request({
        connection: props.connection,
        path: '/rest/api/3/search/jql',
        init: { method: 'POST', body: JSON.stringify(search) },
        schema: jiraMentionIssuesSchema,
      });
      issues.push(...page.issues);
      nextPageToken = page.isLast === true ? null : page.nextPageToken;
      if (nextPageToken === undefined || nextPageToken === null) {
        return { issues, more: false };
      }
    }
    return { issues, more: true };
  }

  private async comments(props: {
    connection: { site: string; authorization: string };
    key: string;
  }): Promise<JiraMentionComment[]> {
    const page = await this.request({
      connection: props.connection,
      path: `/rest/api/3/issue/${props.key}/comment?orderBy=-created&maxResults=${String(commentPageSize)}`,
      init: { method: 'GET' },
      schema: jiraMentionCommentPageSchema,
    });
    return page.comments;
  }

  private async request<S extends z.ZodType>(props: {
    connection: { site: string; authorization: string };
    path: string;
    init: { method: 'GET' | 'POST'; body?: string };
    schema: S;
  }): Promise<z.output<S>> {
    const { site, authorization } = props.connection;
    const response = await this.send({ ...props, authorization });

    if (response.status === 401 || response.status === 403) {
      throw new JiraAccessRefusedError({ status: response.status, site });
    }
    if (response.status === 429) {
      throw new TrackerRateLimitedError({
        provider: 'jira',
        resetAt: JiraRetryAfter.resetAt(response.headers.get('retry-after')),
      });
    }
    if (!response.ok) {
      throw new JiraRequestFailedError({
        status: response.status,
        site,
        messages: jiraErrorBodySchema.parse(await response.text())
          .errorMessages,
      });
    }
    try {
      return props.schema.parse(await response.json());
    } catch (cause) {
      throw new JiraResponseUnreadableError({ site, cause });
    }
  }

  private async send(props: {
    connection: { site: string };
    path: string;
    init: { method: 'GET' | 'POST'; body?: string };
    authorization: string;
  }): Promise<Response> {
    try {
      return await this.fetcher(
        `https://${props.connection.site}${props.path}`,
        {
          ...props.init,
          headers: {
            authorization: props.authorization,
            accept: 'application/json',
            'content-type': 'application/json',
          },
        },
      );
    } catch (cause) {
      throw new JiraUnreachableError({ site: props.connection.site, cause });
    }
  }

  private static jql(props: { since: string; margin: number }): string {
    const minutes =
      Math.ceil((Date.now() - Date.parse(props.since)) / 60_000) + props.margin;
    return `updated >= -${String(Math.max(minutes, props.margin, 1))}m ORDER BY updated ASC`;
  }

  /** Where the next read starts: the last issue reached, but for a continued read never less than a minute past where it began. */
  private static resumeFrom(props: {
    updated: string;
    updatedFrom: string | undefined;
  }): string {
    if (props.updatedFrom === undefined) {
      return props.updated;
    }
    const forward = Date.parse(props.updatedFrom) + 60_000;
    return Date.parse(props.updated) >= forward
      ? props.updated
      : new Date(forward).toISOString();
  }

  private static record(props: {
    site: string;
    issue: { key: string; summary: string };
    comment: JiraMentionComment;
    accountId: string;
  }): Mention[] {
    const { comment, issue } = props;
    const handle = props.accountId.toLowerCase();
    if (
      comment.author === undefined ||
      !comment.mentions.some((named) => named.handle.toLowerCase() === handle)
    ) {
      return [];
    }
    return [
      {
        provider: 'jira',
        externalId: `${props.site}/comment/${comment.id}`,
        url: `https://${props.site}/browse/${issue.key}?focusedCommentId=${comment.id}`,
        kind: 'comment',
        author: comment.author,
        text: comment.text,
        mentions: comment.mentions,
        subject: `${issue.key} ${issue.summary}`,
        createdAt: comment.createdAt,
      },
    ];
  }
}
