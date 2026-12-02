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
  jiraMentionCommentPageSchema,
  jiraMentionIssuesSchema,
} from '#src/contracts/jira-mentions/jira-mention-response.ts';
import { JiraRetryAfter } from '#src/contracts/jira-retry-after/jira-retry-after.ts';
import { jiraErrorBodySchema } from '#src/contracts/jira-search-response.ts';
import {
  JiraAccessRefusedError,
  JiraRequestFailedError,
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';

/** The most recently updated issues one read looks at. */
const issuePageSize = 50;

/** The most comments taken from one issue whose comments the search did not carry in full. */
const commentPageSize = 100;

/** Minutes added to the window so an issue updated as a read began is not missed to clock differences between Dash and Jira. */
const windowMarginMinutes = 5;

const httpJiraMentionReaderPropsSchema = z.object({
  fetch: jiraFetchSchema,
});

/**
 * Reads the comments that name an Atlassian account on the issues a site updated since a
 * moment. One search asks for each issue's summary and comments, newest update first, and an
 * issue whose comments did not all come with it is asked for its comments separately. Jira's
 * own clock decides what "since" means, through a relative window in the search, so the
 * site's time zone never skews it. Read-only.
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
    const page = await this.request({
      connection,
      path: '/rest/api/3/search/jql',
      init: {
        method: 'POST',
        body: JSON.stringify({
          jql: HttpJiraMentionReader.jql(query.since),
          fields: ['summary', 'comment'],
          maxResults: issuePageSize,
        }),
      },
      schema: jiraMentionIssuesSchema,
    });

    const mentions: Mention[] = [];
    for (const issue of page.issues) {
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

    return {
      mentions,
      truncated:
        page.isLast !== true &&
        page.nextPageToken !== undefined &&
        page.nextPageToken !== null,
    };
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

  private static jql(since: string): string {
    const minutes =
      Math.ceil((Date.now() - Date.parse(since)) / 60_000) +
      windowMarginMinutes;
    return `updated >= -${String(Math.max(minutes, windowMarginMinutes))}m ORDER BY updated DESC`;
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
