import { githubTrackerQueries } from '#src/contracts/github-tracker-queries.ts';
import {
  type GithubEpicItem,
  githubEpicsDataSchema,
  githubProjectIssuesDataSchema,
  githubUserProjectItemsDataSchema,
} from '#src/contracts/github-tracker-response.ts';
import type { GraphqlCall } from '#src/services/github-graphql/github-graphql.ts';
import type { GithubReadBudget } from '#src/services/github-task-tracker/github-read-budget.ts';

const epicPageSize = 50;
const maxTicketsPerEpic = 50;
const epicFilter = 'label:epic';
const unreadableIssueErrors = new Set(['NOT_FOUND', 'FORBIDDEN']);

/** One page of a Project's `epic`-labelled items. */
export interface EpicPage {
  items: GithubEpicItem[];
  hasNextPage: boolean;
  endCursor: string | null;
}

/** Where a Project's epic items and their issues come from. */
export interface EpicPages {
  page(props: { projectId: string; after: string | null }): Promise<EpicPage>;
}

/** An organisation's Project, read with the installation token alone. Each query waits for room in `budget` and is counted against it. */
export class InstallationGithubEpicPages implements EpicPages {
  private readonly installation: GraphqlCall;
  private readonly budget: GithubReadBudget;

  constructor(props: { installation: GraphqlCall; budget: GithubReadBudget }) {
    this.installation = props.installation;
    this.budget = props.budget;
  }

  async page(props: {
    projectId: string;
    after: string | null;
  }): Promise<EpicPage> {
    this.budget.assertRoom();
    const data = githubEpicsDataSchema.parse(
      await this.installation({
        query: githubTrackerQueries.epics,
        variables: {
          projectId: props.projectId,
          first: epicPageSize,
          after: props.after,
          filter: epicFilter,
          tickets: maxTicketsPerEpic,
        },
      }),
    );
    this.budget.record(data.rateLimit);
    const items = data.node?.items;
    return {
      items: items?.nodes ?? [],
      hasNextPage: items?.pageInfo.hasNextPage === true,
      endCursor: items?.pageInfo.endCursor ?? null,
    };
  }
}

/**
 * A personal account's Project. The person's token reads which issues sit on it, with their
 * Priority and Target date, and the installation reads those issues and their sub-issues, so
 * the token needs no access to repositories. An item the token can't see, which GitHub
 * redacts, and an issue the installation can't see are skipped. The token's queries are counted
 * against `tokenBudget`, the installation's against `installationBudget`, since GitHub gives
 * each its own hour.
 */
export class PersonalGithubEpicPages implements EpicPages {
  private readonly token: GraphqlCall;
  private readonly installation: GraphqlCall;
  private readonly tokenBudget: GithubReadBudget;
  private readonly installationBudget: GithubReadBudget;

  constructor(props: {
    token: GraphqlCall;
    installation: GraphqlCall;
    tokenBudget: GithubReadBudget;
    installationBudget: GithubReadBudget;
  }) {
    this.token = props.token;
    this.installation = props.installation;
    this.tokenBudget = props.tokenBudget;
    this.installationBudget = props.installationBudget;
  }

  async page(props: {
    projectId: string;
    after: string | null;
  }): Promise<EpicPage> {
    this.tokenBudget.assertRoom();
    const page = githubUserProjectItemsDataSchema.parse(
      await this.token({
        query: githubTrackerQueries.userProjectItems,
        variables: {
          projectId: props.projectId,
          first: epicPageSize,
          after: props.after,
          filter: epicFilter,
        },
      }),
    );
    this.tokenBudget.record(page.rateLimit);
    const references = page.node?.items;
    const nodes = references?.nodes ?? [];
    const ids = nodes.flatMap(({ issueId }) =>
      issueId === null ? [] : [issueId],
    );
    const issues = await this.issues(ids);

    return {
      items: nodes.map(({ priority, targetDate, issueId }) => ({
        priority,
        targetDate,
        content: issueId === null ? null : (issues.get(issueId) ?? null),
      })),
      hasNextPage: references?.pageInfo.hasNextPage === true,
      endCursor: references?.pageInfo.endCursor ?? null,
    };
  }

  private async issues(
    ids: readonly string[],
  ): Promise<Map<string, GithubEpicItem['content']>> {
    if (ids.length === 0) {
      return new Map();
    }
    this.installationBudget.assertRoom();
    const { nodes, rateLimit } = githubProjectIssuesDataSchema.parse(
      await this.installation({
        query: githubTrackerQueries.projectIssues,
        variables: { ids, tickets: maxTicketsPerEpic },
        tolerate: unreadableIssueErrors,
      }),
    );
    this.installationBudget.record(rateLimit);
    return new Map(
      ids.map((id, position) => [id, nodes[position] ?? null] as const),
    );
  }
}
