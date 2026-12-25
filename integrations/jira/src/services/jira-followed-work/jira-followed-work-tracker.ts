import type {
  FollowedWorkFieldMapping,
  FollowedWorkTracker,
  TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import { jiraFetchSchema } from '#src/contracts/jira-connection.ts';
import { JiraTaskTracker } from '#src/services/jira-task-tracker/jira-task-tracker.ts';

const jiraFollowedWorkTrackerPropsSchema = z.object({
  fetch: jiraFetchSchema,
});

/** Reads what a person follows on one Jira site with the email and API token they stored for it, through `JiraTaskTracker`. Read-only. */
export class JiraFollowedWorkTracker implements FollowedWorkTracker {
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof jiraFollowedWorkTrackerPropsSchema> = {}) {
    this.fetcher = jiraFollowedWorkTrackerPropsSchema.parse(props).fetch;
  }

  async read(props: {
    site: string;
    email: string;
    token: string;
    followedKeys: readonly string[];
    fieldMapping?: FollowedWorkFieldMapping | undefined;
  }): Promise<TrackerSnapshot> {
    return new JiraTaskTracker({
      site: props.site,
      email: props.email,
      token: props.token,
      followedKeys: [...props.followedKeys],
      fetch: this.fetcher,
      fieldMapping: props.fieldMapping,
    }).read();
  }
}
