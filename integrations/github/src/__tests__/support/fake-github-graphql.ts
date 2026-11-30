import { request } from '@octokit/request';
import { z } from 'zod';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import {
  appConfig,
  type GithubJson,
} from '#src/__tests__/support/fake-github.ts';
import type { GithubAppConfig } from '#src/contracts/github-app-config.ts';
import { githubInstallationRepositoryPageSize } from '#src/contracts/github-installation-repository-page/github-installation-repository-page.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubActivityFeed } from '#src/services/github-activity-feed/github-activity-feed.ts';
import { GithubTaskTracker } from '#src/services/github-task-tracker/github-task-tracker.ts';

export type GraphqlVariables = Record<
  string,
  string | number | boolean | null | string[]
>;

export interface GraphqlCall {
  operation: string;
  variables: GraphqlVariables;
  authorization: string | null;
}

/** An answer with its own status and headers, such as a 403 with `x-ratelimit-reset`. */
export class GraphqlHttpReply {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: GithubJson;

  constructor(props: {
    status: number;
    headers: Record<string, string>;
    body: GithubJson;
  }) {
    this.status = props.status;
    this.headers = props.headers;
    this.body = props.body;
  }
}

type GraphqlReply = (call: GraphqlCall) => GithubJson | GraphqlHttpReply;

export interface InstalledRepository {
  fullName: string;
  pushedAt: string | null;
  archived?: boolean;
}

type RepositoriesReply = (page: number) => {
  status?: number;
  body: GithubJson;
};

interface RepositoryReplies {
  repositories: RepositoriesReply;
}

const feedOperations = new Set([
  'DashActivity',
  'DashDefaultBranches',
  'DashReleases',
]);

const roomyRateLimit = {
  cost: 1,
  remaining: 4_000,
  resetAt: '2099-01-01T00:00:00Z',
};

const plainDataSchema = z.looseObject({
  data: z.record(z.string(), z.json()),
});

const graphqlBodySchema = z.object({
  query: z.string(),
  variables: z.record(
    z.string(),
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(z.string()),
    ]),
  ),
});

const graphqlRequestBodySchema = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'Expected a JSON body' });
      return z.NEVER;
    }
  })
  .pipe(graphqlBodySchema);

/**
 * Stands in for api.github.com behind an injected `@octokit/request`: mints installation
 * tokens and answers GraphQL by operation name. Unrouted operations answer with an error.
 */
export class FakeGithubGraphql {
  readonly calls: GraphqlCall[] = [];
  readonly tokenRequests: string[] = [];
  readonly documents = new Map<string, string>();
  readonly repositoryPages: number[] = [];
  private readonly rejectedTokens = new Set<string>();
  private readonly operations = new Map<string, GraphqlReply>();
  private readonly replies: RepositoryReplies = {
    repositories: () => ({ body: { total_count: 0, repositories: [] } }),
  };

  on(props: { operation: string; reply: GraphqlReply }): this {
    this.operations.set(props.operation, props.reply);
    return this;
  }

  /** GitHub answers 401 `Bad credentials` to every call made with `token`. */
  rejectToken(token: string): this {
    this.rejectedTokens.add(token);
    return this;
  }

  /** The installation's repository list, served a full page at a time. */
  withInstalledRepositories(
    repositories: readonly InstalledRepository[],
  ): this {
    return this.onRepositories((page) => ({
      body: {
        total_count: repositories.length,
        repositories: repositories
          .slice(
            (page - 1) * githubInstallationRepositoryPageSize,
            page * githubInstallationRepositoryPageSize,
          )
          .map((repository, index) =>
            FakeGithubGraphql.listed({
              id: page * 1000 + index,
              fullName: repository.fullName,
              archived: repository.archived ?? false,
              pushedAt: repository.pushedAt,
            }),
          ),
      },
    }));
  }

  onRepositories(reply: RepositoriesReply): this {
    this.replies.repositories = reply;
    return this;
  }

  /** Empty searches, and every repository asked for exists with no failed runs and no releases. */
  withEmptyActivity(): this {
    return this.on({
      operation: 'DashActivity',
      reply: () => ({
        data: {
          review: ActivityNodes.page({ nodes: [] }),
          authored: ActivityNodes.page({ nodes: [] }),
          assigned: ActivityNodes.page({ nodes: [] }),
          merged: ActivityNodes.page({ nodes: [] }),
        },
      }),
    })
      .on({
        operation: 'DashDefaultBranches',
        reply: ({ variables }) => ({
          data: FakeGithubGraphql.aliased(variables, (fullName) =>
            ActivityNodes.defaultBranchNode({ fullName }),
          ),
        }),
      })
      .on({
        operation: 'DashReleases',
        reply: ({ variables }) => ({
          data: FakeGithubGraphql.aliased(variables, (fullName) =>
            ActivityNodes.releasesNode({ fullName }),
          ),
        }),
      });
  }

  feed(
    credentials: Partial<Pick<GithubAppConfig, 'appId' | 'privateKey'>> = {},
  ): GithubActivityFeed {
    return new GithubActivityFeed({
      appId: appConfig.appId,
      privateKey: appConfig.privateKey,
      ...credentials,
      request: this.request(),
    });
  }

  tracker(): GithubTaskTracker {
    return new GithubTaskTracker({
      appId: appConfig.appId,
      privateKey: appConfig.privateKey,
      request: this.request(),
    });
  }

  request(): GithubRequest {
    return request.defaults({
      headers: { 'user-agent': 'dash-test' },
      request: {
        fetch: async (input: string | URL, init: RequestInit) =>
          this.answer({ url: new URL(input), init }),
      },
    });
  }

  callsTo(operation: string): GraphqlCall[] {
    return this.calls.filter((call) => call.operation === operation);
  }

  private answer(props: { url: URL; init: RequestInit }): Response {
    const { url, init } = props;
    if (url.pathname.endsWith('/access_tokens')) {
      this.tokenRequests.push(url.pathname);
      return Response.json(
        {
          token: 'ghs_installation',
          expires_at: '2099-01-01T00:00:00Z',
          permissions: { metadata: 'read' },
          repository_selection: 'selected',
        },
        { status: 201 },
      );
    }

    if (url.pathname === '/installation/repositories') {
      const page = Number(url.searchParams.get('page'));
      this.repositoryPages.push(page);
      const { status = 200, body: reply } = this.replies.repositories(page);
      return Response.json(reply, { status });
    }

    const authorization = new Headers(init.headers).get('authorization');
    if (
      [...this.rejectedTokens].some(
        (token) => authorization === `token ${token}`,
      )
    ) {
      return Response.json({ message: 'Bad credentials' }, { status: 401 });
    }

    const body = graphqlRequestBodySchema.parse(init.body);
    const operation =
      /query (?<name>\w+)/u.exec(body.query)?.groups?.['name'] ?? '';
    const call: GraphqlCall = {
      operation,
      variables: body.variables,
      authorization,
    };
    this.calls.push(call);
    this.documents.set(operation, body.query);

    const reply = this.operations.get(operation);
    const answer =
      reply === undefined
        ? { data: null, errors: [{ message: `No route for ${operation}` }] }
        : FakeGithubGraphql.withRateLimit({ operation, answer: reply(call) });
    return answer instanceof GraphqlHttpReply
      ? Response.json(answer.body, {
          status: answer.status,
          headers: answer.headers,
        })
      : Response.json(answer);
  }

  /** A repository as the list endpoint answers it, with the fields the tests do not care about filled in. */
  static listed(props: {
    id: number;
    fullName: string;
    archived: boolean;
    pushedAt: string | null;
  }): GithubJson {
    return {
      id: props.id,
      full_name: props.fullName,
      html_url: `https://github.com/${props.fullName}`,
      default_branch: 'main',
      archived: props.archived,
      pushed_at: props.pushedAt,
    };
  }

  /** The activity feed's operations always answer with `rateLimit`, so a reply that leaves it out gets a roomy one. */
  private static withRateLimit(props: {
    operation: string;
    answer: GithubJson | GraphqlHttpReply;
  }): GithubJson | GraphqlHttpReply {
    const parsed = plainDataSchema.safeParse(props.answer);
    if (
      !feedOperations.has(props.operation) ||
      !parsed.success ||
      'rateLimit' in parsed.data.data
    ) {
      return props.answer;
    }
    return {
      ...parsed.data,
      data: { ...parsed.data.data, rateLimit: roomyRateLimit },
    };
  }

  private static aliased(
    variables: GraphqlVariables,
    node: (fullName: string) => GithubJson,
  ): GithubJson {
    return Object.fromEntries(
      Object.keys(variables)
        .filter((key) => key.startsWith('owner'))
        .map((key) => {
          const index = key.slice('owner'.length);
          const fullName = `${String(variables[key])}/${String(variables[`name${index}`])}`;
          return [`repository${index}`, node(fullName)];
        }),
    );
  }
}
