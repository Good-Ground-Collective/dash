import { z } from 'zod';

import { JiraSearchQueries } from '#src/contracts/jira-search-queries.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';
import { JiraRequestFailedError } from '#src/errors.ts';
import type {
  JiraSearch,
  JiraSearchResult,
} from '#src/services/jira-search/jira-search.ts';
import { JiraMissingKeys } from '#src/services/jira-task-tracker/jira-missing-keys.ts';

const keyBatchSize = 50;

const jiraKeySearchPropsSchema = z.object({
  jira: z.custom<JiraSearch>().describe('Runs each batch as one JQL search.'),
});

/** Reads issues by key in batches, skipping the keys Jira says do not exist. */
export class JiraKeySearch {
  private readonly jira: JiraSearch;

  constructor(props: z.input<typeof jiraKeySearchPropsSchema>) {
    this.jira = jiraKeySearchPropsSchema.parse(props).jira;
  }

  /** Keys Jira refuses are appended to `dropped`. Each issue is returned once. */
  async search(props: {
    keys: readonly string[];
    fields: readonly string[];
    dropped: string[];
  }): Promise<JiraSearchResult> {
    const issues = new Map<string, JiraIssue>();
    let truncated = false;

    for (let from = 0; from < props.keys.length; from += keyBatchSize) {
      const found = await this.searchBatch({
        ...props,
        keys: props.keys.slice(from, from + keyBatchSize),
      });
      truncated ||= found.truncated;
      for (const issue of found.issues) {
        issues.set(issue.id, issue);
      }
    }
    return { issues: [...issues.values()], truncated };
  }

  private async searchBatch(props: {
    keys: readonly string[];
    fields: readonly string[];
    dropped: string[];
  }): Promise<JiraSearchResult> {
    const { keys, fields, dropped } = props;
    if (keys.length === 0) {
      return { issues: [], truncated: false };
    }
    try {
      return await this.jira.search(JiraSearchQueries.byKeys(keys), {
        extraFields: fields,
      });
    } catch (error) {
      const missing =
        error instanceof JiraRequestFailedError && error.status === 400
          ? JiraMissingKeys.among({ messages: error.messages, keys })
          : [];
      if (missing.length === 0) {
        throw error;
      }
      dropped.push(...missing);
      return this.searchBatch({
        keys: keys.filter((key) => !missing.includes(key)),
        fields,
        dropped,
      });
    }
  }
}
