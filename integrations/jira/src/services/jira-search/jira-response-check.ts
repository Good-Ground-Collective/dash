import { TrackerRateLimitedError } from '@dash/integrations-core';

import { jiraErrorBodySchema } from '#src/contracts/jira-search-response.ts';
import { JiraRetryAfter } from '#src/definitions/jira-retry-after/jira-retry-after.ts';
import { JiraAccessRefusedError, JiraRequestFailedError } from '#src/errors.ts';

/** Turns a Jira answer that is not a success into the error Dash reports for it. */
export class JiraResponseCheck {
  static async ensureOk(props: {
    response: Response;
    site: string;
  }): Promise<void> {
    const { response, site } = props;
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
  }
}
