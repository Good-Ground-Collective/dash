import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  statusStageChangeBodySchema,
  statusStageResetQuerySchema,
  statusStagesSchema,
} from '#src/objectives/contracts/status-stages.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { StatusStageSettings } from '#src/objectives/services/status-stage-settings/status-stage-settings.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

/**
 * The stage mapping behind Settings › Status mapping, for the connections of the signed-in
 * person’s active workspace; any member may change it, and a status of another workspace’s
 * answers 404:
 * - `GET /objectives/status-stages`: every status Dash has seen, by Jira site and GitHub Project.
 * - `PUT /objectives/status-stages`: puts one status in a stage.
 * - `DELETE /objectives/status-stages?…`: puts it back in its default stage.
 *
 * Changes answer the lists as they are afterwards.
 */
export class StatusStageRoutes {
  private readonly settings: StatusStageSettings;
  private readonly members: SignedInMember;

  constructor(props: {
    settings: StatusStageSettings;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.settings = props.settings;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/status-stages',
      { schema: { response: { 200: statusStagesSchema } } },
      async (request) => this.settings.list(await this.member(request)),
    );

    app.put(
      '/objectives/status-stages',
      {
        config: RouteWrites.browser(),
        schema: {
          body: statusStageChangeBodySchema,
          response: { 200: statusStagesSchema },
        },
      },
      async (request) =>
        this.settings.change({
          ...request.body,
          workspaceId: (await this.member(request)).workspaceId,
        }),
    );

    app.delete(
      '/objectives/status-stages',
      {
        config: RouteWrites.browser(),
        schema: {
          querystring: statusStageResetQuerySchema,
          response: { 200: statusStagesSchema },
        },
      },
      async (request) =>
        this.settings.change({
          ...request.query,
          workspaceId: (await this.member(request)).workspaceId,
          stage: null,
        }),
    );
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return member;
  }
}
