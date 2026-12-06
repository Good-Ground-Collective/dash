import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  statusStageChangeBodySchema,
  statusStageResetQuerySchema,
  statusStagesSchema,
} from '#src/objectives/contracts/status-stages.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { StatusStageSettings } from '#src/objectives/services/status-stage-settings/status-stage-settings.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * The stage mapping behind Settings › Status mapping, for the signed-in person’s connections
 * only; a status of anyone else’s answers 404:
 * - `GET /objectives/status-stages`: every status Dash has seen, by Jira site and GitHub Project.
 * - `PUT /objectives/status-stages`: puts one status in a stage.
 * - `DELETE /objectives/status-stages?…`: puts it back in its default stage.
 *
 * Changes answer the lists as they are afterwards.
 */
export class StatusStageRoutes {
  private readonly settings: StatusStageSettings;
  private readonly person: SignedInPerson;

  constructor(props: {
    settings: StatusStageSettings;
    identity: Pick<Identity, 'session'>;
  }) {
    this.settings = props.settings;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/status-stages',
      { schema: { response: { 200: statusStagesSchema } } },
      async (request) =>
        this.settings.list({ userId: await this.signedIn(request) }),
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
          userId: await this.signedIn(request),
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
          userId: await this.signedIn(request),
          stage: null,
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
