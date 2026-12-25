import {
  guestTokenCapability,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import {
  githubGuestBodySchema,
  githubGuestParamsSchema,
  githubGuestAddedSchema,
  githubGuestsSchema,
} from '#src/connections/contracts/github-guests.ts';
import { SignInRequiredError } from '#src/connections/errors.ts';
import type { GithubGuestThrottle } from '#src/connections/services/github-guest-throttle/github-guest-throttle.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import {
  type GithubGuests,
  VaultedGithubGuests,
} from '#src/connections/services/github-guests/github-guests.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * The GitHub organizations a person reads as a guest, with a classic token that has the `repo` and `read:org` scopes:
 * - `GET /api/github/guests`: their guest connections, each with its organization, the account the token acts as, whether a token is set, its last four characters, whether it is a fine-grained token kept from before and when it expires.
 * - `POST /api/github/guests`: checks the token with GitHub and keeps it, then has the listeners read the new connection. Refuses with 422 a token GitHub rejects, a fine-grained one, one missing a scope, one not authorized for the organization's single sign-on and one that reaches none of the organization's private repositories. Answers a `warning` for a token with scopes beyond the two.
 * - `DELETE /api/github/guests/:id`: removes the guest connection with its token.
 *
 * Adding needs `connections:manage`, and the connection belongs to the active workspace. Listing and removing are by person.
 * Another person's guest connection gets 404. The token is never returned and never logged.
 * Adding and removing are rate-limited for each person.
 */
export class GithubGuestRoutes {
  private readonly guests: GithubGuests;
  private readonly person: SignedInPerson;
  private readonly access: ConnectionAccess;
  private readonly listeners: readonly ConnectListener[];

  constructor(props: {
    guests: GithubGuests;
    identity: Pick<Identity, 'session'>;
    access: ConnectionAccess;
    listeners: readonly ConnectListener[];
  }) {
    this.guests = props.guests;
    this.person = new SignedInPerson({ identity: props.identity });
    this.access = props.access;
    this.listeners = props.listeners;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/github/guests',
      { schema: { response: { 200: githubGuestsSchema } } },
      async (request) =>
        this.guests.list({ userId: await this.signedIn(request) }),
    );

    app.post(
      '/api/github/guests',
      {
        config: RouteWrites.browser(),
        schema: {
          body: githubGuestBodySchema,
          response: { 201: githubGuestAddedSchema },
        },
      },
      async (request, reply) => {
        const { userId, workspaceId } = await this.access.manager(request);
        const guest = await this.guests.add({
          ...request.body,
          userId,
          workspaceId,
        });
        await this.notify({ request, userId, workspaceId });
        return reply.code(201).send(guest);
      },
    );

    app.delete(
      '/api/github/guests/:id',
      {
        config: RouteWrites.browser(),
        schema: {
          params: githubGuestParamsSchema,
          response: { 200: githubGuestsSchema },
        },
      },
      async (request) =>
        this.guests.remove({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
        }),
    );
  }

  /** Tells each listener the person has a new GitHub connection to read. One failing never stops the rest or the answer: the schedule reads the connection soon anyway. */
  private async notify(props: {
    request: FastifyRequest;
    userId: string;
    workspaceId: string;
  }): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener.connected({
          provider: 'github',
          userId: props.userId,
          workspaceId: props.workspaceId,
        });
      } catch (error) {
        props.request.log.error(
          {
            provider: 'github',
            error:
              error instanceof Error
                ? `${error.name}: ${error.message}`
                : 'unknown',
          },
          'A listener failed after a GitHub guest connection was added',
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

  /** The routes over the vault, or null when there is no vault or no provider checks GitHub guest tokens. */
  static offered(props: {
    registry: IntegrationRegistry;
    vault: GithubGuestVault | null;
    throttle: GithubGuestThrottle;
    identity: Pick<Identity, 'session'>;
    access: ConnectionAccess;
    listeners: readonly ConnectListener[];
  }): GithubGuestRoutes | null {
    const inspector = props.registry
      .offering(guestTokenCapability)
      .find(
        ({ integration }) => integration.provider === 'github',
      )?.implementation;
    if (props.vault === null || inspector === undefined) {
      return null;
    }
    return new GithubGuestRoutes({
      guests: new VaultedGithubGuests({
        vault: props.vault,
        inspector,
        throttle: props.throttle,
      }),
      identity: props.identity,
      access: props.access,
      listeners: props.listeners,
    });
  }
}
