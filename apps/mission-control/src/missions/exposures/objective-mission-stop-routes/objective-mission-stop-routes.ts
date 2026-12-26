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
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const objectiveMissionStopRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  stops: z.custom<MissionStopRequests>(),
});

/**
 * `POST /objectives/:id/mission/stop`, for a signed-in person and from a Dash web origin only:
 * stops their own open mission task for the objective when there is one, with or without an active
 * workspace. Otherwise it stops their active workspace's open mission task on one of its objectives,
 * whoever started it, or without one queues an `agent.stop` for the session of the latest mission
 * over it, and answers 202 with it, or with the one already pending. It answers 401 without a
 * person's session and, when they have no mission task of their own, 409 without an active
 * workspace, 404 for an objective the workspace has not got or one with no mission task and no
 * report, and 409 when the mission is complete.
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
      async (request, reply) => {
        const requested =
          (await this.stops.stopOwnTask({
            userId: await this.userId(request),
            objectiveId: request.params.id,
          })) ?? (await this.requestInWorkspace(request, request.params.id));
        return await reply.code(202).send(requested);
      },
    );
  }

  private async requestInWorkspace(
    request: FastifyRequest,
    objectiveId: string,
  ): Promise<MissionStopRequestResponse> {
    const { userId, workspaceId } = await this.member(request);
    return this.stops.request({ userId, workspaceId, objectiveId });
  }

  private async userId(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return userId;
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return member;
  }
}
