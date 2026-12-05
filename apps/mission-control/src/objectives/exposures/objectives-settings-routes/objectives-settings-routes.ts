import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  objectivesFilterBodySchema,
  objectivesFilterReading,
  objectivesFilterSchema,
} from '#src/objectives/contracts/objectives-settings.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * `GET /objectives/settings` and `PUT /objectives/settings`: the /objectives filter the
 * signed-in person last chose, so the page opens on it from any device.
 */
export class ObjectivesSettingsRoutes {
  private readonly settings: ObjectivesSettingsRepository;
  private readonly person: SignedInPerson;

  constructor(props: {
    settings: ObjectivesSettingsRepository;
    identity: Pick<Identity, 'session'>;
  }) {
    this.settings = props.settings;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/settings',
      { schema: { response: { 200: objectivesFilterSchema } } },
      async (request) =>
        this.settings.filter({ userId: await this.signedIn(request) }),
    );

    app.put(
      '/objectives/settings',
      {
        config: RouteWrites.browser(),
        schema: {
          body: objectivesFilterBodySchema,
          response: { 200: objectivesFilterSchema },
        },
      },
      async (request) => {
        const userId = await this.signedIn(request);
        await this.settings.setFilter({
          userId,
          filter: objectivesFilterReading.parse(request.body),
        });
        return this.settings.filter({ userId });
      },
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
