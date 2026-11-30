import { TrackerRateLimitedError } from '@dash/integrations-core';
import { z } from 'zod';

import { jiraSearchFields } from '#src/contracts/jira-search-queries.ts';
import {
  type JiraIssue,
  jiraSearchPageSchema,
} from '#src/contracts/jira-search-response.ts';
import { JiraAccessRefusedError, JiraRequestFailedError } from '#src/errors.ts';

const pageSize = 100;
const maxPages = 10;
const defaultRetryAfterSeconds = 60;

export const jiraSiteSchema = z
  .string()
  .regex(
    /^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/iu,
    'Expected a site host such as example.atlassian.net',
  );

export const jiraFetchSchema = z
  .custom<typeof fetch>((value) => value instanceof Function)
  .default(() => globalThis.fetch.bind(globalThis));

const httpJiraSearchPropsSchema = z.object({
  site: jiraSiteSchema,
  email: z.email(),
  token: z.string().min(1),
  fetch: jiraFetchSchema,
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
  search(jql: string): Promise<JiraSearchResult>;
}

/** Searches a Jira Cloud site through `/rest/api/3/search/jql` with an email and API token, following `nextPageToken` for at most `maxPages` pages of `pageSize`. */
export class HttpJiraSearch implements JiraSearch {
  private readonly site: string;
  private readonly authorization: string;
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof httpJiraSearchPropsSchema>) {
    const valid = httpJiraSearchPropsSchema.parse(props);
    this.site = valid.site;
    this.fetcher = valid.fetch;
    this.authorization = `Basic ${Buffer.from(`${valid.email}:${valid.token}`).toString('base64')}`;
  }

  async search(jql: string): Promise<JiraSearchResult> {
    const issues: JiraIssue[] = [];
    let nextPageToken: string | undefined;

    for (let page = 0; page < maxPages; page += 1) {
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

  private async fetchPage(props: {
    jql: string;
    nextPageToken: string | undefined;
  }) {
    const body: JiraSearchBody = {
      jql: props.jql,
      fields: jiraSearchFields,
      maxResults: pageSize,
    };
    if (props.nextPageToken !== undefined) {
      body.nextPageToken = props.nextPageToken;
    }

    const response = await this.fetcher(
      `https://${this.site}/rest/api/3/search/jql`,
      {
        method: 'POST',
        headers: {
          authorization: this.authorization,
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );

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
      });
    }
    return jiraSearchPageSchema.parse(await response.json());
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
