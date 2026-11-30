import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import type { JiraFollowRepository } from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';

/** Where the ideas and epics followed on each Jira site are kept, and who is told when they change. */
export interface JiraFollowing {
  repository: JiraFollowRepository;
  listeners: readonly JiraFollowListener[];
}
