import {
  projectsTokenBodySchema,
  projectsTokenParamsSchema,
  projectsTokenSavedSchema,
  projectsTokenStatusSchema,
} from '#src/connections/contracts/projects-tokens.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { ProjectsTokens } from '#src/connections/services/projects-tokens/projects-tokens.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * A personal-account connection's Projects token, for the workspace the connection belongs to:
 * - `GET /api/connections/:id/projects-token`: whether one is set, its last four characters and its scopes.
 * - `PUT /api/connections/:id/projects-token`: checks the token with the provider and keeps it, replacing any earlier one. The answer carries a warning when the token can do more than Dash needs.
 * - `DELETE /api/connections/:id/projects-token`: removes it.
 *
 * Every member reads; saving and removing need `connections:manage`. Any id that is not a
 * connection of the active workspace gets 404. The token is never returned and never logged. Saving and removing are rate-limited for each person.
 */
export class ProjectsTokenRoutes {
  private readonly tokens: ProjectsTokens;
  private readonly access: ConnectionAccess;

  constructor(props: {
    tokens: ProjectsTokens;
    access: ConnectionAccess;
  }) {
    this.tokens = props.tokens;
    this.access = props.access;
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
      async (request) => {
        const { workspaceId } = await this.access.reader(request);
        return this.tokens.status({
          workspaceId,
          connectionId: request.params.id,
        });
      },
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
      async (request) => {
        const { userId, workspaceId } = await this.access.manager(request);
        return this.tokens.save({
          userId,
          workspaceId,
          connectionId: request.params.id,
          token: request.body.token,
        });
      },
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
      async (request) => {
        const { userId, workspaceId } = await this.access.manager(request);
        return this.tokens.remove({
          userId,
          workspaceId,
          connectionId: request.params.id,
        });
      },
    );
  }
}
