import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  benchConfigOverridesSchema,
  benchConfigParamsSchema,
  benchPersonalChangeSchema,
  benchSettingsListSchema,
  benchSettingsSchema,
} from '#src/benches/contracts/bench-config.ts';
import { BenchesSignInRequiredError } from '#src/benches/errors.ts';
import type { OwnedBenchSettings } from '#src/benches/services/owned-bench-settings/owned-bench-settings.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const benchSettingsRoutesPropsSchema = z.object({
  settings: z.custom<OwnedBenchSettings>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * The benches of the signed-in person's active workspace, and what each watches: `GET /api/benches/settings`,
 * and `GET` and `PUT /api/benches/:benchId/settings` for one. A `PUT` replaces the bench's
 * overrides, so sending none resets it to the defaults. Another workspace's bench answers
 * 404, as an unknown one does.
 *
 * `PUT /api/benches/:benchId/personal` marks a bench Personal or Shared, which only its pairer
 * may do. A Shared bench can't be marked Personal while anyone else's work on it is unfinished.
 * Once the pairer leaves the workspace, a Personal bench takes no one's work.
 */
export class BenchSettingsRoutes {
  private readonly settings: OwnedBenchSettings;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof benchSettingsRoutesPropsSchema>) {
    const parsed = benchSettingsRoutesPropsSchema.parse(props);
    this.settings = parsed.settings;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/settings',
      { schema: { response: { 200: benchSettingsListSchema } } },
      async (request) => ({
        benches: await this.settings.list({
          workspaceId: (await this.signedIn(request)).workspaceId,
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
          workspaceId: (await this.signedIn(request)).workspaceId,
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
          workspaceId: (await this.signedIn(request)).workspaceId,
          benchId: request.params.benchId,
          overrides: request.body,
        }),
    );

    this.registerPersonal(app);
  }

  private registerPersonal(app: ZodFastifyInstance): void {
    app.put(
      '/api/benches/:benchId/personal',
      {
        config: RouteWrites.browser(),
        schema: {
          params: benchConfigParamsSchema,
          body: benchPersonalChangeSchema,
          response: { 200: benchSettingsSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.signedIn(request);
        return this.settings.setPersonal({
          userId,
          workspaceId,
          benchId: request.params.benchId,
          personal: request.body.personal,
        });
      },
    );
  }

  private async signedIn(
    request: Parameters<SignedInMember['inActiveWorkspace']>[0],
  ): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new BenchesSignInRequiredError();
    }
    return member;
  }
}
