import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  statusStageChangeBodySchema,
  statusStageResetQuerySchema,
  statusStagesSchema,
} from '#src/objectives/contracts/status-stages.ts';
import {
  ObjectivesSignInRequiredError,
  StatusStageNotFoundError,
} from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/**
 * What Settings › Status mapping calls. No status is listed, so there is none to change, and the
 * page loads empty. Reading needs a signed-in member of the active workspace. Changing needs
 * `connections:manage` and answers 403 without it:
 * - `GET /objectives/status-stages`: an empty list.
 * - `PUT` and `DELETE /objectives/status-stages`: 404 `STATUS_NOT_FOUND`.
 */
export class StatusStageRoutes {
  private readonly members: SignedInMember;
  private readonly authorization: WorkspaceAuthorization;

  constructor(props: {
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    authorization: WorkspaceAuthorization;
  }) {
    this.members = new SignedInMember(props);
    this.authorization = props.authorization;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/status-stages',
      { schema: { response: { 200: statusStagesSchema } } },
      async (request) => {
        await this.member(request);
        return { lists: [] };
      },
    );

    app.put(
      '/objectives/status-stages',
      {
        config: RouteWrites.browser(),
        schema: { body: statusStageChangeBodySchema },
      },
      async (request) => {
        await this.requireManager(request);
        throw new StatusStageNotFoundError(request.body);
      },
    );

    app.delete(
      '/objectives/status-stages',
      {
        config: RouteWrites.browser(),
        schema: { querystring: statusStageResetQuerySchema },
      },
      async (request) => {
        await this.requireManager(request);
        throw new StatusStageNotFoundError(request.query);
      },
    );
  }

  /**
   * A signed-out person or one who left the workspace is refused as a read is, before the
   * permission is checked.
   */
  private async requireManager(request: FastifyRequest): Promise<void> {
    await this.member(request);
    await this.authorization.require({
      request,
      permission: 'connections:manage',
    });
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return member;
  }
}
