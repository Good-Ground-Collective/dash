import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  missionReadinessParamsSchema,
  missionReadinessQuerySchema,
  missionReadinessResponseSchema,
} from '#src/tasks/missions/contracts/mission-readiness.ts';
import type { MissionReadiness } from '#src/tasks/missions/services/mission-readiness/mission-readiness.ts';

const missionReadinessRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  readiness: z.custom<MissionReadiness>(),
});

/**
 * `GET /objectives/:id/mission/readiness`, for a signed-in person: whether an agent can run a
 * mission over one of their objectives. It answers 401 without a session, and 404 for an objective
 * the person cannot see or an agent they cannot run.
 */
export class MissionReadinessRoutes {
  private readonly person: SignedInPerson;
  private readonly readiness: MissionReadiness;

  constructor(props: z.input<typeof missionReadinessRoutesPropsSchema>) {
    const parsed = missionReadinessRoutesPropsSchema.parse(props);
    this.person = new SignedInPerson({ identity: parsed.identity });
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
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new ObjectivesSignInRequiredError();
        }
        return this.readiness.of({
          ...request.query,
          ownerUserId: userId,
          objectiveId: request.params.id,
          log: request.log,
        });
      },
    );
  }
}
