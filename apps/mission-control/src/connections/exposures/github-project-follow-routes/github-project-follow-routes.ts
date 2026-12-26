import {
  followableProjectsCapability,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import type { FastifyRequest } from 'fastify';

import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { GithubProjectFollowing } from '#src/connections/contracts/github-project-following.ts';
import {
  githubProjectChoicesQuerySchema,
  githubProjectChoicesSchema,
  githubProjectFollowBodySchema,
  githubProjectFollowConnectionParamsSchema,
  githubProjectFollowParamsSchema,
  githubProjectFollowsSchema,
} from '#src/connections/contracts/github-project-follows.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import {
  type GithubProjectFollows,
  OwnedGithubProjectFollows,
} from '#src/connections/services/github-project-follows/github-project-follows.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * The GitHub Projects followed on one of the active workspace's connections, which are all Dash reads
 * from it once any is followed:
 * - `GET /api/connections/:id/github-projects?after=`: a page of the Projects the connection can read, most recently updated first, followed or not. Needs `connections:manage`, since a listing reads the account with the token of whoever added it. Pass the answer's `nextCursor` as `after` for older ones. Refuses with 422 a personal account without a Projects token GitHub accepts and 429 when GitHub's budget for the connection is spent.
 * - `GET /api/connections/:id/github-project-follows`: what is followed.
 * - `POST /api/connections/:id/github-project-follows`: follows one.
 * - `DELETE /api/connections/:id/github-project-follows/:projectId`: stops following one.
 *
 * Following and unfollowing answer what is followed afterwards, and tell the listeners, so the
 * connection is read again soon. Every member reads what is followed; listing the choices,
 * following and unfollowing need `connections:manage`. Another workspace's connection gets 404.
 */
export class GithubProjectFollowRoutes {
  private readonly follows: GithubProjectFollows;
  private readonly listeners: readonly GithubProjectFollowListener[];
  private readonly access: ConnectionAccess;

  constructor(props: {
    follows: GithubProjectFollows;
    listeners: readonly GithubProjectFollowListener[];
    access: ConnectionAccess;
  }) {
    this.follows = props.follows;
    this.listeners = props.listeners;
    this.access = props.access;
  }

  register(app: ZodFastifyInstance): void {
    this.registerReads(app);
    this.registerChanges(app);
  }

  private registerReads(app: ZodFastifyInstance): void {
    app.get(
      '/api/connections/:id/github-projects',
      {
        schema: {
          params: githubProjectFollowConnectionParamsSchema,
          querystring: githubProjectChoicesQuerySchema,
          response: { 200: githubProjectChoicesSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.access.manager(request);
        return this.follows.available({
          workspaceId,
          connectionId: request.params.id,
          after: request.query.after,
        });
      },
    );

    app.get(
      '/api/connections/:id/github-project-follows',
      {
        schema: {
          params: githubProjectFollowConnectionParamsSchema,
          response: { 200: githubProjectFollowsSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.access.reader(request);
        return this.follows.list({
          workspaceId,
          connectionId: request.params.id,
        });
      },
    );
  }

  private registerChanges(app: ZodFastifyInstance): void {
    app.post(
      '/api/connections/:id/github-project-follows',
      {
        config: RouteWrites.browser(),
        schema: {
          params: githubProjectFollowConnectionParamsSchema,
          body: githubProjectFollowBodySchema,
          response: { 201: githubProjectFollowsSchema },
        },
      },
      async (request, reply) => {
        const { workspaceId } = await this.access.manager(request);
        const followed = await this.follows.follow({
          workspaceId,
          connectionId: request.params.id,
          project: request.body,
        });
        await this.announce({ request, connectionId: request.params.id });
        return reply.code(201).send(followed);
      },
    );

    app.delete(
      '/api/connections/:id/github-project-follows/:projectId',
      {
        config: RouteWrites.browser(),
        schema: {
          params: githubProjectFollowParamsSchema,
          response: { 200: githubProjectFollowsSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.access.manager(request);
        const followed = await this.follows.unfollow({
          workspaceId,
          connectionId: request.params.id,
          projectId: request.params.projectId,
        });
        await this.announce({ request, connectionId: request.params.id });
        return followed;
      },
    );
  }

  /** Each listener's failure is logged and never fails the change or another listener: the next scheduled read catches up. */
  private async announce(props: {
    request: FastifyRequest;
    connectionId: string;
  }): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener.followsChanged({ connectionId: props.connectionId });
      } catch (error) {
        props.request.log.error(
          {
            error:
              error instanceof Error
                ? `${error.name}: ${error.message}`
                : 'unknown',
          },
          'Starting a read after a GitHub Project follow change failed',
        );
      }
    }
  }

  /** The routes over the stored follows, or null when they are missing or no provider lists a GitHub account's Projects. */
  static offered(props: {
    registry: IntegrationRegistry;
    connections: ConnectionRepository;
    following: GithubProjectFollowing | null;
    projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;
    access: ConnectionAccess;
  }): GithubProjectFollowRoutes | null {
    const projects = props.registry
      .offering(followableProjectsCapability)
      .find(
        ({ integration }) => integration.provider === 'github',
      )?.implementation;
    if (props.following === null || projects === undefined) {
      return null;
    }
    return new GithubProjectFollowRoutes({
      follows: new OwnedGithubProjectFollows({
        connections: props.connections,
        follows: props.following.repository,
        projects,
        projectsTokens: props.projectsTokens,
      }),
      listeners: props.following.listeners,
      access: props.access,
    });
  }
}
