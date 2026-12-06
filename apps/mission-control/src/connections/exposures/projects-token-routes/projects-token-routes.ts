import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  projectsTokenBodySchema,
  projectsTokenParamsSchema,
  projectsTokenSavedSchema,
  projectsTokenStatusSchema,
} from '#src/connections/contracts/projects-tokens.ts';
import { SignInRequiredError } from '#src/connections/errors.ts';
import type { ProjectsTokens } from '#src/connections/services/projects-tokens/projects-tokens.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * A personal-account connection's Projects token, for the person who made the connection:
 * - `GET /api/connections/:id/projects-token`: whether one is set, its last four characters and its scopes.
 * - `PUT /api/connections/:id/projects-token`: checks the token with the provider and keeps it, replacing any earlier one. The answer carries a warning when the token can do more than Dash needs.
 * - `DELETE /api/connections/:id/projects-token`: removes it.
 *
 * Anyone else, and any id that is not a connection of theirs, gets 404. The token is never
 * returned and never logged. Saving and removing are rate-limited for each person.
 */
export class ProjectsTokenRoutes {
  private readonly tokens: ProjectsTokens;
  private readonly person: SignedInPerson;

  constructor(props: {
    tokens: ProjectsTokens;
    identity: Pick<Identity, 'session'>;
  }) {
    this.tokens = props.tokens;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/connections/:id/projects-token',
      {
        schema: {
          params: projectsTokenParamsSchema,
          response: { 200: projectsTokenStatusSchema },
        },
      },
      async (request) =>
        this.tokens.status({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
        }),
    );

    app.put(
      '/api/connections/:id/projects-token',
      {
        config: RouteWrites.browser(),
        schema: {
          params: projectsTokenParamsSchema,
          body: projectsTokenBodySchema,
          response: { 200: projectsTokenSavedSchema },
        },
      },
      async (request) =>
        this.tokens.save({
          userId: await this.signedIn(request),
          connectionId: request.params.id,
          token: request.body.token,
        }),
    );

    app.delete(
      '/api/connections/:id/projects-token',
      {
        config: RouteWrites.browser(),
        schema: {
          params: projectsTokenParamsSchema,
          response: { 200: projectsTokenStatusSchema },
        },
      },
      async (request) =>
        this.tokens.remove({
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
}
