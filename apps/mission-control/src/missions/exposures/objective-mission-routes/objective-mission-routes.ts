import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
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

const objectiveMissionRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  missions: z.custom<ObjectiveMissions>(),
  chats: z.custom<MissionChats>(),
});

/**
 * `GET /objectives/:id/mission`, for a signed-in person: the latest mission snapshot of one of
 * their objectives with the latest stop asked for over its session, `mission` being null when
 * none has reported, and beside it `missionChat`, the chat of the mission they started on it. An
 * epic with no mission of its own is answered its initiative's, `coveredBy` naming it. It
 * answers 401 without a session and 404 for an objective the person cannot see.
 */
export class ObjectiveMissionRoutes {
  private readonly person: SignedInPerson;
  private readonly missions: ObjectiveMissions;
  private readonly chats: MissionChats;

  constructor(props: z.input<typeof objectiveMissionRoutesPropsSchema>) {
    const parsed = objectiveMissionRoutesPropsSchema.parse(props);
    this.person = new SignedInPerson({ identity: parsed.identity });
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
        const userId = await this.signedIn(request);
        const objectiveId = request.params.id;
        const mission = await this.missions.latest({ userId, objectiveId });
        const missionChat = await this.chatOf({
          userId,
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
    objectiveId: string;
    coveredBy: CoveringInitiative | null;
  }): Promise<ObjectiveMissionResponse['missionChat']> {
    const { userId: ownerUserId, objectiveId, coveredBy } = props;
    const own = await this.chats.forObjective({ ownerUserId, objectiveId });
    if (coveredBy === null || openTaskStates.some((s) => s === own?.state)) {
      return own;
    }
    const covering = await this.chats.forObjective({
      ownerUserId,
      objectiveId: coveredBy.id,
    });
    return covering === null ? own : { ...covering, coveredBy };
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return userId;
  }
}
