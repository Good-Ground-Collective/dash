import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  benchConfigOverridesSchema,
  benchConfigParamsSchema,
  benchSettingsListSchema,
  benchSettingsSchema,
} from '#src/benches/contracts/bench-config.ts';
import { BenchesSignInRequiredError } from '#src/benches/errors.ts';
import type { OwnedBenchSettings } from '#src/benches/services/owned-bench-settings/owned-bench-settings.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const benchSettingsRoutesPropsSchema = z.object({
  settings: z.custom<OwnedBenchSettings>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * The benches the signed-in person owns, and what each watches: `GET /api/benches/settings`,
 * and `GET` and `PUT /api/benches/:benchId/settings` for one. A `PUT` replaces the bench's
 * overrides, so sending none resets it to the defaults. A bench the person doesn't own answers
 * 404, as an unknown one does.
 */
export class BenchSettingsRoutes {
  private readonly settings: OwnedBenchSettings;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof benchSettingsRoutesPropsSchema>) {
    const parsed = benchSettingsRoutesPropsSchema.parse(props);
    this.settings = parsed.settings;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/settings',
      { schema: { response: { 200: benchSettingsListSchema } } },
      async (request) => ({
        benches: await this.settings.list({
          ownerUserId: await this.signedIn(request),
        }),
      }),
    );

    app.get(
      '/api/benches/:benchId/settings',
      {
        schema: {
          params: benchConfigParamsSchema,
          response: { 200: benchSettingsSchema },
        },
      },
      async (request) =>
        this.settings.find({
          ownerUserId: await this.signedIn(request),
          benchId: request.params.benchId,
        }),
    );

    app.put(
      '/api/benches/:benchId/settings',
      {
        config: RouteWrites.browser(),
        schema: {
          params: benchConfigParamsSchema,
          body: benchConfigOverridesSchema,
          response: { 200: benchSettingsSchema },
        },
      },
      async (request) =>
        this.settings.change({
          ownerUserId: await this.signedIn(request),
          benchId: request.params.benchId,
          overrides: request.body,
        }),
    );
  }

  private async signedIn(
    request: Parameters<SignedInPerson['of']>[0],
  ): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new BenchesSignInRequiredError();
    }
    return userId;
  }
}
