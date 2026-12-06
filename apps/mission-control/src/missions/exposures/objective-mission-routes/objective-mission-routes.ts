import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  objectiveMissionParamsSchema,
  objectiveMissionResponseSchema,
} from '#src/missions/contracts/objective-mission.ts';
import type { ObjectiveMissions } from '#src/missions/services/objective-missions/objective-missions.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const objectiveMissionRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  missions: z.custom<ObjectiveMissions>(),
});

/**
 * `GET /objectives/:id/mission`, for a signed-in person: the latest mission snapshot of one of
 * their objectives with the latest stop asked for over its session, or `{ mission: null }` when
 * none has reported. It answers 401 without a session and 404 for an objective the person cannot
 * see.
 */
export class ObjectiveMissionRoutes {
  private readonly person: SignedInPerson;
  private readonly missions: ObjectiveMissions;

  constructor(props: z.input<typeof objectiveMissionRoutesPropsSchema>) {
    const parsed = objectiveMissionRoutesPropsSchema.parse(props);
    this.person = new SignedInPerson({ identity: parsed.identity });
    this.missions = parsed.missions;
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
      async (request) => ({
        mission: await this.missions.latest({
          userId: await this.signedIn(request),
          objectiveId: request.params.id,
        }),
      }),
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return userId;
  }
}
