import type { FollowableProjectPage } from '#src/contracts/followable-projects/followable-projects-records.ts';

/**
 * Lists the Projects one installation of the provider's app can read, so a person can choose
 * which to follow. A personal account's Projects are listed with its owner's `projectsToken`,
 * and are unreadable without one. Pages are cut by the provider, most recently updated first,
 * so older Projects are reached by passing back each page's `nextCursor`.
 */
export interface FollowableProjects {
  list(props: {
    installationId: string;
    account: { login: string; kind: 'organization' | 'user' };
    projectsToken?: string | undefined;
    after?: string | undefined;
  }): Promise<FollowableProjectPage>;
}
