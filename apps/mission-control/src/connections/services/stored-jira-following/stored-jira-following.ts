import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import type { JiraFollowing } from '#src/connections/contracts/jira-following.ts';
import { DrizzleJiraFollowRepository } from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** The Jira follows kept in the database. */
export class StoredJiraFollowing {
  /** Follows stored in `database`, with `listeners` told of every change. */
  static of(props: {
    database: Database;
    listeners: readonly JiraFollowListener[];
  }): JiraFollowing {
    return {
      repository: new DrizzleJiraFollowRepository({
        database: props.database,
      }),
      listeners: props.listeners,
    };
  }
}
