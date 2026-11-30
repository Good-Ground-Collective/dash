import {
  followableWorkCapability,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import {
  jiraFollowBodySchema,
  jiraFollowMatchesSchema,
  jiraFollowParamsSchema,
  jiraFollowSearchQuerySchema,
  jiraFollowSiteParamsSchema,
  jiraFollowsSchema,
} from '#src/connections/contracts/jira-follows.ts';
import { SignInRequiredError } from '#src/connections/errors.ts';
import type { JiraFollowRepository } from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';
import {
  type JiraSiteFollows,
  VaultedJiraSiteFollows,
} from '#src/connections/services/jira-site-follows/jira-site-follows.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

/** Where the ideas and epics followed on each Jira site are kept, and who is told when they change. */
export interface JiraFollowing {
  repository: JiraFollowRepository;
  listeners: readonly JiraFollowListener[];
}

/**
 * The ideas and epics a person follows on one of their Jira sites, which are all Dash reads
 * from it:
 * - `GET /api/jira/sites/:id/follows`: what is followed, each with its key, summary and kind.
 * - `GET /api/jira/sites/:id/follow-search?q=`: at most 50 ideas and epics of the site matching a key or words of the summary, followed or not. Refuses with 422 a token Atlassian rejects and 502 when Atlassian gives no usable answer.
 * - `POST /api/jira/sites/:id/follows`: follows one.
 * - `DELETE /api/jira/sites/:id/follows/:key`: stops following one.
 *
 * Following and unfollowing answer what is followed afterwards, and tell the listeners, so the
 * site is read again soon. Another person's site gets 404.
 */
export class JiraFollowRoutes {
  private readonly follows: JiraSiteFollows;
  private readonly listeners: readonly JiraFollowListener[];
  private readonly person: SignedInPerson;

  constructor(props: {
    follows: JiraSiteFollows;
    listeners: readonly JiraFollowListener[];
    identity: Pick<Identity, 'session'>;
  }) {
    this.follows = props.follows;
    this.listeners = props.listeners;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    this.registerReads(app);
    this.registerChanges(app);
  }

  private registerReads(app: ZodFastifyInstance): void {
    app.get(
      '/api/jira/sites/:id/follows',
      {
        schema: {
          params: jiraFollowSiteParamsSchema,
          response: { 200: jiraFollowsSchema },
        },
      },
      async (request) =>
        this.follows.list({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
        }),
    );

    app.get(
      '/api/jira/sites/:id/follow-search',
      {
        schema: {
          params: jiraFollowSiteParamsSchema,
          querystring: jiraFollowSearchQuerySchema,
          response: { 200: jiraFollowMatchesSchema },
        },
      },
      async (request) =>
        this.follows.search({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
          text: request.query.q,
        }),
    );
  }

  private registerChanges(app: ZodFastifyInstance): void {
    app.post(
      '/api/jira/sites/:id/follows',
      {
        schema: {
          params: jiraFollowSiteParamsSchema,
          body: jiraFollowBodySchema,
          response: { 201: jiraFollowsSchema },
        },
      },
      async (request, reply) => {
        const followed = await this.follows.follow({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
          work: request.body,
        });
        await this.announce({ request, connectionId: request.params.id });
        return reply.code(201).send(followed);
      },
    );

    app.delete(
      '/api/jira/sites/:id/follows/:key',
      {
        schema: {
          params: jiraFollowParamsSchema,
          response: { 200: jiraFollowsSchema },
        },
      },
      async (request) => {
        const followed = await this.follows.unfollow({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
          key: request.params.key,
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
          'Starting a read after a Jira follow change failed',
        );
      }
    }
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new SignInRequiredError();
    }
    return userId;
  }

  /** The routes over the vault and the stored follows, or null when either is missing or no provider searches a Jira site's ideas and epics. */
  static offered(props: {
    registry: IntegrationRegistry;
    vault: JiraSiteVault | null;
    following: JiraFollowing | null;
    identity: Pick<Identity, 'session'>;
  }): JiraFollowRoutes | null {
    const finder = props.registry
      .offering(followableWorkCapability)
      .find(
        ({ integration }) => integration.provider === 'jira',
      )?.implementation;
    if (
      props.vault === null ||
      props.following === null ||
      finder === undefined
    ) {
      return null;
    }
    return new JiraFollowRoutes({
      follows: new VaultedJiraSiteFollows({
        vault: props.vault,
        follows: props.following.repository,
        finder,
      }),
      listeners: props.following.listeners,
      identity: props.identity,
    });
  }
}
