import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { SignInRoutes } from '#src/flight-rules-sign-in/exposures/sign-in-routes/sign-in-routes.ts';
import { AtlassianSignInFlow } from '#src/flight-rules-sign-in/services/sign-in-flow/sign-in-flow.ts';
import type { IntegrationsModule } from '#src/integrations/module.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { FlightRulesSignInSettings } from '#src/platform/definitions/config/flight-rules-sign-in-environment.ts';
import { publicBaseUrlSchema } from '#src/platform/definitions/config/web-address-schemas.ts';

const flightRulesSignInModulePropsSchema = z.object({
  settings: z
    .custom<FlightRulesSignInSettings | null>()
    .describe('Null leaves the service off.'),
  publicUrl: publicBaseUrlSchema.describe(
    "Mission Control's public address, under which Atlassian sends people back.",
  ),
  integrations: z.custom<Pick<IntegrationsModule, 'atlassianSignIn'>>(),
});

/** The Jira sign-in service for flight-rules, under `/oauth/flight-rules/atlassian`. Without settings it registers no routes. */
export class FlightRulesSignInModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof flightRulesSignInModulePropsSchema>) {
    const { settings, publicUrl, integrations } =
      flightRulesSignInModulePropsSchema.parse(input);

    const routes =
      settings === null
        ? null
        : new SignInRoutes({
            flow: new AtlassianSignInFlow({
              signIn: integrations.atlassianSignIn({
                clientId: settings.clientId,
                clientSecret: settings.clientSecret,
                redirectUri: `${publicUrl}/oauth/flight-rules/atlassian/callback`,
              }),
              appId: settings.clientId,
              secret: settings.loginSecret,
            }),
          });

    this.plugin = async (app) => {
      routes?.register(app);
    };
  }
}
