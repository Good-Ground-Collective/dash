import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { MissionChats } from '#src/missions/contracts/mission-chat.ts';
import {
  type CoveringInitiative,
  type ObjectiveMissionResponse,
  objectiveMissionParamsSchema,
  objectiveMissionResponseSchema,
} from '#src/missions/contracts/objective-mission.ts';
import type { ObjectiveMissions } from '#src/missions/services/objective-missions/objective-missions.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const objectiveMissionRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  missions: z.custom<ObjectiveMissions>(),
  chats: z.custom<MissionChats>(),
});

/**
 * `GET /objectives/:id/mission`, for a signed-in person: their latest mission snapshot of one of
 * their active workspace's objectives with the latest stop asked for over its session, `mission`
 * being null when none has reported, and beside it `missionChat`, the chat of the workspace's mission
 * on it, whoever started it. An epic with no mission of its own is answered its initiative's, `coveredBy`
 * naming it. It answers 401 without a session and 404 for an objective the workspace has not got.
 */
export class ObjectiveMissionRoutes {
  private readonly members: SignedInMember;
  private readonly missions: ObjectiveMissions;
  private readonly chats: MissionChats;

  constructor(props: z.input<typeof objectiveMissionRoutesPropsSchema>) {
    const parsed = objectiveMissionRoutesPropsSchema.parse(props);
    this.members = new SignedInMember(parsed);
    this.missions = parsed.missions;
    this.chats = parsed.chats;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/:id/mission',
      {
        schema: {
          params: objectiveMissionParamsSchema,
          response: { 200: objectiveMissionResponseSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.member(request);
        const objectiveId = request.params.id;
        const mission = await this.missions.latest({
          userId,
          workspaceId,
          objectiveId,
        });
        const missionChat = await this.chatOf({
          userId,
          workspaceId,
          objectiveId,
          coveredBy: mission?.coveredBy ?? null,
        });
        return { mission, missionChat };
      },
    );
  }

  /** The objective's own unended chat wins over that of the initiative covering it. */
  private async chatOf(props: {
    userId: string;
    workspaceId: string;
    objectiveId: string;
    coveredBy: CoveringInitiative | null;
  }): Promise<ObjectiveMissionResponse['missionChat']> {
    const { userId: readerUserId, workspaceId, objectiveId, coveredBy } = props;
    const own = await this.chats.forObjective({
      readerUserId,
      workspaceId,
      objectiveId,
    });
    if (coveredBy === null || openTaskStates.some((s) => s === own?.state)) {
      return own;
    }
    const covering = await this.chats.forObjective({
      readerUserId,
      workspaceId,
      objectiveId: coveredBy.id,
    });
    return covering === null ? own : { ...covering, coveredBy };
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return member;
  }
}
