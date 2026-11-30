import type { DueWork, DueWorkReader } from '@dash/integrations-core';
import { z } from 'zod';

import {
  jiraFetchSchema,
  jiraSiteSchema,
} from '#src/contracts/jira-connection.ts';
import { JiraSearchQueries } from '#src/contracts/jira-search-queries.ts';
import { HttpJiraSearch } from '#src/services/jira-search/jira-search.ts';

/** The most issues one read keeps. */
const maxIssues = 50;

const httpJiraDueWorkReaderPropsSchema = z.object({
  fetch: jiraFetchSchema,
});

/**
 * Reads the open Jira issues assigned to the account the credentials act as that are due by the
 * end of the week, earliest due first, in one page of at most 50. Each issue links to its page
 * on the site. Read-only.
 */
export class HttpJiraDueWorkReader implements DueWorkReader {
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof httpJiraDueWorkReaderPropsSchema> = {}) {
    this.fetcher = httpJiraDueWorkReaderPropsSchema.parse(props).fetch;
  }

  async read(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<DueWork> {
    const site = jiraSiteSchema.parse(props.site);
    const found = await new HttpJiraSearch({
      site,
      email: props.email,
      token: props.token,
      fetch: this.fetcher,
    }).search(JiraSearchQueries.assignedDueThisWeek(), { limit: maxIssues });

    return {
      items: found.issues.flatMap((issue) =>
        issue.fields.dueDate === null
          ? []
          : [
              {
                key: issue.key,
                title: issue.fields.summary,
                url: `https://${site}/browse/${issue.key}`,
                dueDate: issue.fields.dueDate,
              },
            ],
      ),
      truncated: found.truncated,
    };
  }
}
