import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  missionReadinessParamsSchema,
  missionReadinessQuerySchema,
  missionReadinessResponseSchema,
} from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { MissionReadiness } from '#src/tasks/missions/services/mission-readiness/mission-readiness.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const missionReadinessRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  readiness: z.custom<MissionReadiness>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * `GET /objectives/:id/mission/readiness`, for a signed-in person: whether an agent can run a
 * mission over one of their objectives. It answers 401 without a session, and 404 for an objective
 * the person cannot see or an agent they cannot run.
 */
export class MissionReadinessRoutes {
  private readonly members: SignedInMember;
  private readonly readiness: MissionReadiness;

  constructor(props: z.input<typeof missionReadinessRoutesPropsSchema>) {
    const parsed = missionReadinessRoutesPropsSchema.parse(props);
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.readiness = parsed.readiness;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/:id/mission/readiness',
      {
        schema: {
          params: missionReadinessParamsSchema,
          querystring: missionReadinessQuerySchema,
          response: { 200: missionReadinessResponseSchema },
        },
      },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new ObjectivesSignInRequiredError();
        }
        return this.readiness.of({
          ...request.query,
          ownerUserId: member.userId,
          workspaceId: member.workspaceId,
          objectiveId: request.params.id,
          log: request.log,
        });
      },
    );
  }
}
