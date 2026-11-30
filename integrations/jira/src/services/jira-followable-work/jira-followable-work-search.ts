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
      const { issues } = await search.search(
        JiraFollowQueries.matching(props.text),
      );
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

  private static work(issue: JiraIssue): FollowableWork {
    return {
      key: issue.key,
      summary: issue.fields.summary,
      kind:
        issue.fields.issueType.name.toLowerCase() === 'idea' ? 'idea' : 'epic',
    };
  }
}
