import { z } from 'zod';
import type {
  JiraFollowList,
  JiraWork,
} from '#lib/api/jira-follows/jira-follow-contracts.ts';
import type { JiraFollowChanges } from '#lib/api/jira-follows/jira-follows.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** The fewest characters a search is sent for; Mission Control refuses less. */
export const minimumJiraSearchLength = 2;

/**
 * What reading or changing a site's follows, or searching it, gave. `follows` carries
 * everything followed now, `matches` the ideas and epics a search found, and `problem` a
 * message to show. `signed-out` means the session is gone.
 */
export type JiraFollowOutcome =
  | { kind: 'follows'; follows: JiraFollowList['follows'] }
  | { kind: 'matches'; matches: JiraWork[] }
  | { kind: 'problem'; message: string }
  | { kind: 'signed-out' };

export const jiraFollowFlowPropsSchema = z.object({
  follows: z.custom<JiraFollowChanges>(),
});

export type JiraFollowFlowProps = z.input<typeof jiraFollowFlowPropsSchema>;

const shownCodes = new Set([
  'JIRA_SITE_REFUSED',
  'JIRA_SITE_UNAVAILABLE',
  'JIRA_SITE_NOT_FOUND',
]);

/** What a person follows on their Jira sites, as the picker on the Objectives page changes it. */
export class JiraFollowFlow {
  private readonly follows: JiraFollowChanges;

  constructor(props: JiraFollowFlowProps) {
    this.follows = jiraFollowFlowPropsSchema.parse(props).follows;
  }

  async load(props: { id: string }): Promise<JiraFollowOutcome> {
    return this.attempt({
      failure: 'Dash couldn’t list what you follow. Reload to try again.',
      run: async () => ({
        kind: 'follows',
        ...(await this.follows.list(props)),
      }),
    });
  }

  /** Searching for fewer than two characters asks nothing and finds nothing. */
  async search(props: {
    id: string;
    text: string;
  }): Promise<JiraFollowOutcome> {
    const text = props.text.trim();
    if (text.length < minimumJiraSearchLength) {
      return { kind: 'matches', matches: [] };
    }
    return this.attempt({
      failure: 'Dash couldn’t search that site. Try again.',
      run: async () => ({
        kind: 'matches',
        ...(await this.follows.search({ id: props.id, text })),
      }),
    });
  }

  async follow(props: {
    id: string;
    work: JiraWork;
  }): Promise<JiraFollowOutcome> {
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
    key: string;
  }): Promise<JiraFollowOutcome> {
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
    run: () => Promise<JiraFollowOutcome>;
  }): Promise<JiraFollowOutcome> {
    try {
      return await props.run();
    } catch (cause) {
      if (cause instanceof MissionControlError && cause.status === 401) {
        return { kind: 'signed-out' };
      }
      const shown =
        cause instanceof MissionControlError && shownCodes.has(cause.code);
      return {
        kind: 'problem',
        message: shown ? cause.message : props.failure,
      };
    }
  }
}
