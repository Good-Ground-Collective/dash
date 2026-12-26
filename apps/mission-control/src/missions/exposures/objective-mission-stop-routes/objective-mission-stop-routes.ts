import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  type MissionStopRequestResponse,
  missionStopRequestResponseSchema,
} from '#src/missions/contracts/mission-stop.ts';
import { objectiveMissionParamsSchema } from '#src/missions/contracts/objective-mission.ts';
import type { MissionStopRequests } from '#src/missions/services/mission-stop-requests/mission-stop-requests.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { ActiveWorkspaceRequiredError } from '#src/workspaces/errors.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const objectiveMissionStopRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  stops: z.custom<MissionStopRequests>(),
});

/**
 * `POST /objectives/:id/mission/stop`, for a signed-in person and from a Dash web origin only:
 * answers 202 with the stop asked of what their active workspace runs on the objective, whoever
 * started it: its open mission task, or else an `agent.stop` for the session of its latest mission,
 * or the one already pending. When the active workspace has nothing to stop, or they have none,
 * their own open mission task in another workspace is stopped. It answers 401 without a person's
 * session and, when nothing was stopped, 409 without an active workspace, 404 for an objective the
 * workspace has not got or one no mission has reported over, and 409 when the mission is complete.
 */
export class ObjectiveMissionStopRoutes {
  private readonly person: SignedInPerson;
  private readonly members: SignedInMember;
  private readonly stops: MissionStopRequests;

  constructor(props: z.input<typeof objectiveMissionStopRoutesPropsSchema>) {
    const parsed = objectiveMissionStopRoutesPropsSchema.parse(props);
    this.person = new SignedInPerson({ identity: parsed.identity });
    this.members = new SignedInMember(parsed);
    this.stops = parsed.stops;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/objectives/:id/mission/stop',
      {
        config: RouteWrites.browser(),
        schema: {
          params: objectiveMissionParamsSchema,
          response: { 202: missionStopRequestResponseSchema },
        },
      },
      async (request, reply) =>
        reply.code(202).send(await this.stop(request, request.params.id)),
    );
  }

  private async stop(
    request: FastifyRequest,
    objectiveId: string,
  ): Promise<MissionStopRequestResponse> {
    const userId = await this.userId(request);
    const member = await this.members.of(request);
    if (member !== null) {
      return this.stops.request({
        userId,
        workspaceId: member.workspaceId,
        objectiveId,
      });
    }

    const own = await this.stops.stopOwnTask({ userId, objectiveId });
    if (own === null) {
      throw new ActiveWorkspaceRequiredError();
    }
    return own;
  }

  private async userId(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return userId;
  }
}
