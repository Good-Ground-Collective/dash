import type {
  FollowedWorkTracker,
  TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import { jiraFetchSchema } from '#src/contracts/jira-connection.ts';
import { JiraTaskTracker } from '#src/services/jira-task-tracker/jira-task-tracker.ts';

const jiraFollowedWorkTrackerPropsSchema = z.object({
  fetch: jiraFetchSchema,
});

/** Reads what a person follows on one Jira site with a login for it, through `JiraTaskTracker`. Read-only. */
export class JiraFollowedWorkTracker implements FollowedWorkTracker {
  private readonly fetcher: typeof fetch;

  constructor(props: z.input<typeof jiraFollowedWorkTrackerPropsSchema> = {}) {
    this.fetcher = jiraFollowedWorkTrackerPropsSchema.parse(props).fetch;
  }

  async read(
    props: Parameters<FollowedWorkTracker['read']>[0],
  ): Promise<TrackerSnapshot> {
    return new JiraTaskTracker({
      ...props,
      followedKeys: [...props.followedKeys],
      fetch: this.fetcher,
    }).read();
  }
}
