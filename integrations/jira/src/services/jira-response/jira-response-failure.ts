import { TrackerRateLimitedError } from '@dash/integrations-core';

import { jiraErrorBodySchema } from '#src/contracts/jira-search-response.ts';
import { JiraRetryAfter } from '#src/definitions/jira-retry-after/jira-retry-after.ts';
import { JiraAccessRefusedError, JiraRequestFailedError } from '#src/errors.ts';

/** Names the error Dash reports for a Jira answer that is not a success. */
export class JiraResponseFailure {
  /** Null when the answer is a success. The caller raises what this returns. */
  static async failureOf(props: {
    response: Response;
    site: string;
  }): Promise<Error | null> {
    const { response, site } = props;
    if (response.status === 401 || response.status === 403) {
      return new JiraAccessRefusedError({ status: response.status, site });
    }
    if (response.status === 429) {
      return new TrackerRateLimitedError({
        provider: 'jira',
        resetAt: JiraRetryAfter.resetAt(response.headers.get('retry-after')),
      });
    }
    if (response.ok) {
      return null;
    }
    return new JiraRequestFailedError({
      status: response.status,
      site,
      messages: jiraErrorBodySchema.parse(await response.text()).errorMessages,
    });
  }
}
