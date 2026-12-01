import { z } from 'zod';
import type {
  GithubProject,
  GithubProjectChoices,
} from '#lib/api/github-project-follows/github-project-follow-contracts.ts';
import type { GithubProjectFollowChanges } from '#lib/api/github-project-follows/github-project-follows.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/**
 * What reading or changing a connection's follows, or listing its Projects, gave. `follows`
 * carries everything followed now, `projects` a page of the Projects the connection can read,
 * `unreadable` a personal account whose Projects need a Projects token, and `problem` a message
 * to show. `signed-out` means the session is gone.
 */
export type GithubProjectFollowOutcome =
  | { kind: 'follows'; follows: GithubProject[] }
  | { kind: 'projects'; page: GithubProjectChoices }
  | { kind: 'unreadable' }
  | { kind: 'problem'; message: string }
  | { kind: 'signed-out' };

export const githubProjectFollowFlowPropsSchema = z.object({
  follows: z.custom<GithubProjectFollowChanges>(),
});

export type GithubProjectFollowFlowProps = z.input<
  typeof githubProjectFollowFlowPropsSchema
>;

const shownCodes = new Set([
  'GITHUB_PROJECTS_RATE_LIMITED',
  'GITHUB_PROJECT_FOLLOW_LIMIT',
  'GITHUB_CONNECTION_NOT_FOUND',
]);

/** What a person follows on their GitHub connections, as the picker on the Objectives page changes it. */
export class GithubProjectFollowFlow {
  private readonly follows: GithubProjectFollowChanges;

  constructor(props: GithubProjectFollowFlowProps) {
    this.follows = githubProjectFollowFlowPropsSchema.parse(props).follows;
  }

  async load(props: { id: string }): Promise<GithubProjectFollowOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t list what you follow. Reload to try again.',
      run: async () => ({
        kind: 'follows',
        ...(await this.follows.list(props)),
      }),
    });
  }

  /** One page of the Projects the connection can read; pass the page's `nextCursor` as `after` for older ones. */
  async projects(props: {
    id: string;
    after?: string | undefined;
  }): Promise<GithubProjectFollowOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t list this connection’s Projects. Try again.',
      run: async () => ({
        kind: 'projects',
        page: await this.follows.available(props),
      }),
    });
  }

  async follow(props: {
    id: string;
    project: GithubProject;
  }): Promise<GithubProjectFollowOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t follow that. Try again.',
      run: async () => ({
        kind: 'follows',
        ...(await this.follows.follow(props)),
      }),
    });
  }

  async unfollow(props: {
    id: string;
    projectId: string;
  }): Promise<GithubProjectFollowOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t stop following that. Try again.',
      run: async () => ({
        kind: 'follows',
        ...(await this.follows.unfollow(props)),
      }),
    });
  }

  private async attempt(props: {
    failure: string;
    run: () => Promise<GithubProjectFollowOutcome>;
  }): Promise<GithubProjectFollowOutcome> {
    try {
      return await props.run();
    } catch (cause) {
      if (cause instanceof MissionControlError) {
        if (cause.status === 401) return { kind: 'signed-out' };
        if (cause.code === 'GITHUB_PROJECTS_UNREADABLE') {
          return { kind: 'unreadable' };
        }
        if (shownCodes.has(cause.code)) {
          return { kind: 'problem', message: cause.message };
        }
      }
      return { kind: 'problem', message: props.failure };
    }
  }
}
