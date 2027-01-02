import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { PresenceRoutes } from '#src/presence/exposures/presence-routes/presence-routes.ts';

const presenceModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
});

/**
 * Whether a person is away, which sent their agents' questions to Dash. Everyone now is, and no
 * one can change it; older forwarders still ask, for the owner of their key.
 */
export class PresenceModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof presenceModulePropsSchema>) {
    const routes = new PresenceRoutes(presenceModulePropsSchema.parse(input));
    this.plugin = async (app) => {
      routes.register(app);
    };
  }
}
