import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { missionStopRequestResponseSchema } from '#src/missions/contracts/mission-stop.ts';
import { objectiveMissionParamsSchema } from '#src/missions/contracts/objective-mission.ts';
import type { MissionStopRequests } from '#src/missions/services/mission-stop-requests/mission-stop-requests.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const objectiveMissionStopRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  stops: z.custom<MissionStopRequests>(),
});

/**
 * `POST /objectives/:id/mission/stop`, for a signed-in person and from a Dash web origin only:
 * stops their open mission task for the objective when there is one. Otherwise it queues an
 * `agent.stop` for the session of the latest mission over one of their objectives and answers 202
 * with it, or with the one already pending. It answers 401 without a session and, when there is no
 * mission task, 404 for an objective the person cannot see or one no mission has reported over, and
 * 409 when the mission is complete.
 */
export class ObjectiveMissionStopRoutes {
  private readonly person: SignedInPerson;
  private readonly stops: MissionStopRequests;

  constructor(props: z.input<typeof objectiveMissionStopRoutesPropsSchema>) {
    const parsed = objectiveMissionStopRoutesPropsSchema.parse(props);
    this.person = new SignedInPerson({ identity: parsed.identity });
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
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new ObjectivesSignInRequiredError();
        }
        const requested = await this.stops.request({
          userId,
          objectiveId: request.params.id,
        });
        return await reply.code(202).send(requested);
      },
    );
  }
}
