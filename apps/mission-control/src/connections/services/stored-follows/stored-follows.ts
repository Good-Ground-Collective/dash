import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { GithubProjectFollowing } from '#src/connections/contracts/github-project-following.ts';
import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import type { JiraFollowing } from '#src/connections/contracts/jira-following.ts';
import {
  DrizzleGithubProjectFollowRepository,
  type GithubProjectFollowRepository,
} from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';
import {
  DrizzleJiraFollowRepository,
  type JiraFollowRepository,
} from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** What people follow on their connections, kept in the database: the Jira ideas and epics of each site, and the GitHub Projects of each connection. */
export class StoredFollows {
  readonly jira: JiraFollowRepository;
  readonly githubProjects: GithubProjectFollowRepository;

  constructor(props: { database: Database }) {
    this.jira = new DrizzleJiraFollowRepository({ database: props.database });
    this.githubProjects = new DrizzleGithubProjectFollowRepository({
      database: props.database,
    });
  }

  /** Each kind of follow with `listeners` told of every change to it, ready for the connections module. */
  listenedBy(
    listeners: readonly (JiraFollowListener & GithubProjectFollowListener)[],
  ) {
    return {
      jiraFollowing: {
        repository: this.jira,
        listeners,
      } satisfies JiraFollowing,
      githubProjectFollowing: {
        repository: this.githubProjects,
        listeners,
      } satisfies GithubProjectFollowing,
    };
  }
}
