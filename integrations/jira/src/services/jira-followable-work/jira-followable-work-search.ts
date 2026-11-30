import {
  type FollowableWork,
  type FollowableWorkSearch,
  maxFollowableWorkMatches,
  SiteCredentialsRejectedError,
  SiteUnavailableError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import { JiraFollowQueries } from '#src/contracts/jira-follow-queries.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';
import {
  JiraAccessRefusedError,
  JiraRequestFailedError,
  JiraResponseUnreadableError,
  JiraUnreachableError,
} from '#src/errors.ts';
import { HttpJiraSearch } from '#src/services/jira-search/jira-search.ts';

const provider = 'jira';
const pageSize = 20;
const ideaTypeMissing =
  /value 'Idea' does not exist for the field 'issuetype'/iu;

/**
 * Finds the ideas (Jira Product Discovery) and epics of a site to follow, by key or words of
 * the summary, in one search of a small page. A search never answers more than the page, and
 * never more than `maxFollowableWorkMatches`. Read-only.
 */
export class JiraFollowableWorkSearch implements FollowableWorkSearch {
  private readonly fetcher: typeof fetch;

  constructor(props: { fetch?: typeof fetch } = {}) {
    this.fetcher = props.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async find(props: {
    site: string;
    email: string;
    token: string;
    text: string;
  }): Promise<FollowableWork[]> {
    const { site } = props;
    const search = new HttpJiraSearch({
      site,
      email: props.email,
      token: props.token,
      pageSize,
      maxPages: 1,
      fetch: this.fetcher,
    });

    try {
      const issues = await JiraFollowableWorkSearch.issues({
        search,
        text: props.text,
      });
      return issues
        .slice(0, maxFollowableWorkMatches)
        .map((issue) => JiraFollowableWorkSearch.work(issue));
    } catch (cause) {
      if (cause instanceof JiraAccessRefusedError) {
        throw new SiteCredentialsRejectedError({ provider, site, cause });
      }
      if (
        cause instanceof JiraRequestFailedError ||
        cause instanceof JiraResponseUnreadableError ||
        cause instanceof JiraUnreachableError ||
        cause instanceof TrackerRateLimitedError
      ) {
        throw new SiteUnavailableError({ provider, site, cause });
      }
      throw cause;
    }
  }

  /** The ideas and epics, or only the epics when the site has no Idea issue type. */
  private static async issues(props: {
    search: HttpJiraSearch;
    text: string;
  }): Promise<JiraIssue[]> {
    try {
      return await JiraFollowableWorkSearch.run({
        ...props,
        jql: JiraFollowQueries.matching(props.text),
      });
    } catch (cause) {
      if (!JiraFollowableWorkSearch.lacksIdeaType(cause)) {
        throw cause;
      }
      return JiraFollowableWorkSearch.run({
        ...props,
        jql: JiraFollowQueries.epicsMatching(props.text),
      });
    }
  }

  /** One search. A key Jira says does not exist (a 400) finds nothing rather than failing. */
  private static async run(props: {
    search: HttpJiraSearch;
    text: string;
    jql: string;
  }): Promise<JiraIssue[]> {
    try {
      return (await props.search.search(props.jql)).issues;
    } catch (cause) {
      if (
        JiraFollowQueries.isKey(props.text) &&
        cause instanceof JiraRequestFailedError &&
        cause.status === 400 &&
        !JiraFollowableWorkSearch.lacksIdeaType(cause)
      ) {
        return [];
      }
      throw cause;
    }
  }

  private static lacksIdeaType(cause: unknown): boolean {
    return (
      cause instanceof JiraRequestFailedError &&
      cause.status === 400 &&
      cause.messages.some((message) => ideaTypeMissing.test(message))
    );
  }

  private static work(issue: JiraIssue): FollowableWork {
    return {
      key: issue.key,
      summary: issue.fields.summary,
      kind:
        issue.fields.issueType.name.toLowerCase() === 'idea' ? 'idea' : 'epic',
    };
  }
}
