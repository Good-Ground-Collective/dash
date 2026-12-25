import {
  type IntegrationRegistry,
  siteCredentialCapability,
} from '@dash/integrations-core';
import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  jiraSiteBodySchema,
  jiraSiteParamsSchema,
  jiraSiteSchema,
  jiraSitesSchema,
} from '#src/connections/contracts/jira-sites.ts';
import { SignInRequiredError } from '#src/connections/errors.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import {
  type JiraSites,
  VaultedJiraSites,
} from '#src/connections/services/jira-sites/jira-sites.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * The Atlassian sites a person reads Jira from:
 * - `GET /api/jira/sites`: their sites, each with its address, the account's name, whether a token is set, its last four characters and when Atlassian last accepted it.
 * - `POST /api/jira/sites`: checks the email and API token with the site and keeps them. Refuses with 422 a site that doesn't exist, credentials Atlassian rejects, and an account with no Jira access.
 * - `DELETE /api/jira/sites/:id`: removes the site with its token.
 *
 * Adding needs `connections:manage`, and the site's connection belongs to the active workspace. Listing and removing are by person.
 * Another person's site gets 404. The token is never returned and never logged. Adding and
 * removing are rate-limited for each person.
 */
export class JiraSiteRoutes {
  private readonly sites: JiraSites;
  private readonly person: SignedInPerson;
  private readonly access: ConnectionAccess;

  constructor(props: {
    sites: JiraSites;
    identity: Pick<Identity, 'session'>;
    access: ConnectionAccess;
  }) {
    this.sites = props.sites;
    this.person = new SignedInPerson({ identity: props.identity });
    this.access = props.access;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/jira/sites',
      { schema: { response: { 200: jiraSitesSchema } } },
      async (request) =>
        this.sites.list({ userId: await this.signedIn(request) }),
    );

    app.post(
      '/api/jira/sites',
      {
        config: RouteWrites.browser(),
        schema: {
          body: jiraSiteBodySchema,
          response: { 201: jiraSiteSchema },
        },
      },
      async (request, reply) => {
        const { userId, workspaceId } = await this.access.manager(request);
        const site = await this.sites.add({
          ...request.body,
          userId,
          workspaceId,
        });
        return reply.code(201).send(site);
      },
    );

    app.delete(
      '/api/jira/sites/:id',
      {
        config: RouteWrites.browser(),
        schema: {
          params: jiraSiteParamsSchema,
          response: { 200: jiraSitesSchema },
        },
      },
      async (request) =>
        this.sites.remove({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
        }),
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new SignInRequiredError();
    }
    return userId;
  }

  /** The routes over the vault, or null when there is no vault or no provider checks Jira site credentials. */
  static offered(props: {
    registry: IntegrationRegistry;
    vault: JiraSiteVault | null;
    throttle: JiraSiteThrottle;
    identity: Pick<Identity, 'session'>;
    access: ConnectionAccess;
  }): JiraSiteRoutes | null {
    const inspector = props.registry
      .offering(siteCredentialCapability)
      .find(
        ({ integration }) => integration.provider === 'jira',
      )?.implementation;
    if (props.vault === null || inspector === undefined) {
      return null;
    }
    return new JiraSiteRoutes({
      sites: new VaultedJiraSites({
        vault: props.vault,
        inspector,
        throttle: props.throttle,
      }),
      identity: props.identity,
      access: props.access,
    });
  }
}
