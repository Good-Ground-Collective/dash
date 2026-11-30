import { TrackerRateLimitedError } from '@dash/integrations-core';
import { z } from 'zod';

import { jiraConnectionPropsSchema } from '#src/contracts/jira-connection.ts';
import { jiraSearchFields } from '#src/contracts/jira-search-queries.ts';
import {
  jiraErrorBodySchema,
  type JiraIssue,
  jiraSearchPageSchema,
} from '#src/contracts/jira-search-response.ts';
import {
  JiraAccessRefusedError,
  JiraRequestFailedError,
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';

const defaultRetryAfterSeconds = 60;

const httpJiraSearchPropsSchema = jiraConnectionPropsSchema.extend({
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(100)
    .describe('Issues asked for in each page.'),
  maxPages: z
    .number()
    .int()
    .min(1)
    .default(10)
    .describe('Pages followed before the result is marked truncated.'),
});

interface JiraSearchBody {
  jql: string;
  fields: readonly string[];
  maxResults: number;
  nextPageToken?: string;
}

/** What one JQL search found. `truncated` is true when the page cap cut it short. */
export interface JiraSearchResult {
  issues: JiraIssue[];
  truncated: boolean;
}

/** Runs a JQL search and returns every issue it matches, up to a cap. */
export interface JiraSearch {
  /** `limit` asks for no more than that many issues, from a single page, and marks the result truncated when more matched. */
  search(
    jql: string,
    options?: { limit?: number | undefined },
  ): Promise<JiraSearchResult>;
}

/** Searches a Jira Cloud site through `/rest/api/3/search/jql` with an email and API token, following `nextPageToken` for at most `maxPages` pages of `pageSize`: 10 pages of 100 unless the caller asks for less. */
export class HttpJiraSearch implements JiraSearch {
  private readonly site: string;
  private readonly authorization: string;
  private readonly fetcher: typeof fetch;
  private readonly pageSize: number;
  private readonly maxPages: number;

  constructor(props: z.input<typeof httpJiraSearchPropsSchema>) {
    const valid = httpJiraSearchPropsSchema.parse(props);
    this.site = valid.site;
    this.pageSize = valid.pageSize;
    this.maxPages = valid.maxPages;
    this.fetcher = valid.fetch;
    this.authorization = `Basic ${Buffer.from(`${valid.email}:${valid.token}`).toString('base64')}`;
  }

  async search(
    jql: string,
    options: { limit?: number | undefined } = {},
  ): Promise<JiraSearchResult> {
    if (options.limit !== undefined) {
      return this.searchOnePage({ jql, limit: options.limit });
    }

    const issues: JiraIssue[] = [];
    let nextPageToken: string | undefined;

    for (let page = 0; page < this.maxPages; page += 1) {
      const answer = await this.fetchPage({ jql, nextPageToken });
      issues.push(...answer.issues);

      if (
        answer.isLast === true ||
        answer.nextPageToken === undefined ||
        answer.nextPageToken === null
      ) {
        return { issues, truncated: false };
      }
      nextPageToken = answer.nextPageToken;
    }
    return { issues, truncated: true };
  }

  private async searchOnePage(props: {
    jql: string;
    limit: number;
  }): Promise<JiraSearchResult> {
    const limit = Math.min(props.limit, this.pageSize);
    const answer = await this.fetchPage({
      jql: props.jql,
      nextPageToken: undefined,
      maxResults: limit,
    });
    const hasMore =
      answer.isLast !== true &&
      answer.nextPageToken !== undefined &&
      answer.nextPageToken !== null;
    return {
      issues: answer.issues.slice(0, limit),
      truncated: hasMore || answer.issues.length > limit,
    };
  }

  private async fetchPage(props: {
    jql: string;
    nextPageToken: string | undefined;
    maxResults?: number;
  }) {
    const body: JiraSearchBody = {
      jql: props.jql,
      fields: jiraSearchFields,
      maxResults: props.maxResults ?? this.pageSize,
    };
    if (props.nextPageToken !== undefined) {
      body.nextPageToken = props.nextPageToken;
    }

    const response = await this.send(body);

    if (response.status === 401 || response.status === 403) {
      throw new JiraAccessRefusedError({
        status: response.status,
        site: this.site,
      });
    }
    if (response.status === 429) {
      throw new TrackerRateLimitedError({
        provider: 'jira',
        resetAt: HttpJiraSearch.retryAt(response.headers.get('retry-after')),
      });
    }
    if (!response.ok) {
      throw new JiraRequestFailedError({
        status: response.status,
        site: this.site,
        messages: jiraErrorBodySchema.parse(await response.text())
          .errorMessages,
      });
    }
    try {
      return jiraSearchPageSchema.parse(await response.json());
    } catch (cause) {
      throw new JiraResponseUnreadableError({ site: this.site, cause });
    }
  }

  private async send(body: JiraSearchBody): Promise<Response> {
    try {
      return await this.fetcher(`https://${this.site}/rest/api/3/search/jql`, {
        method: 'POST',
        headers: {
          authorization: this.authorization,
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (cause) {
      throw new JiraUnreachableError({ site: this.site, cause });
    }
  }

  /** `Retry-After` is seconds or an HTTP date; a missing or unreadable one waits a minute. */
  private static retryAt(header: string | null): Date {
    const now = Date.now();
    const seconds = Number(header);
    if (header !== null && header.trim() !== '' && Number.isFinite(seconds)) {
      return new Date(now + seconds * 1000);
    }
    const date = header === null ? Number.NaN : Date.parse(header);
    return new Date(
      Number.isNaN(date) ? now + defaultRetryAfterSeconds * 1000 : date,
    );
  }
}
