import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { GithubProjectFollowRepository } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';

/** Where the GitHub Projects followed on each connection are kept, and who is told when they change. */
export interface GithubProjectFollowing {
  repository: GithubProjectFollowRepository;
  listeners: readonly GithubProjectFollowListener[];
}
