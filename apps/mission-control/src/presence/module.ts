import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { BrowserWriteGuard } from '#src/platform/exposures/http/browser-write-guard.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { PresenceRoutes } from '#src/presence/exposures/presence-routes/presence-routes.ts';
import {
  DrizzleUserPresenceRepository,
  type UserPresenceRepository,
} from '#src/presence/repositories/user-presence/user-presence-repository.ts';
import { PublishingPresenceKeeping } from '#src/presence/services/presence-keeping/presence-keeping.ts';

const presenceModulePropsSchema = z.object({
  presence: z.custom<UserPresenceRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  authentication: z.custom<AgentAuthentication>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  webOrigins: z
    .array(z.string())
    .readonly()
    .describe('The web origins a signed-in person may change I’m away from.'),
});

/**
 * Whether each person is away: the switch behind sending agent questions to Dash. The web app,
 * the phone and the CLI all change it, and every forwarder reads it for the owner of its key.
 * A change reaches the person's open tabs as `presence.updated`.
 */
export class PresenceModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof presenceModulePropsSchema>) {
    const props = presenceModulePropsSchema.parse(input);
    const routes = new PresenceRoutes({
      presence: new PublishingPresenceKeeping({
        presence: props.presence,
        liveEvents: props.liveEvents,
      }),
      authentication: props.authentication,
      principals: props.principals,
      browserWrites: new BrowserWriteGuard({ origins: props.webOrigins }),
      identity: props.identity,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. The web origins that may change I’m away are the CORS allowlist. */
  static on(props: {
    database: Database;
    liveEvents: LiveEvents;
    auth: Pick<AuthModule, 'identity' | 'agentAuthentication'>;
    servicePrincipals: Pick<ServicePrincipalRepository, 'find'>;
    config: { corsOrigins: readonly string[] };
  }): PresenceModule {
    return new PresenceModule({
      presence: new DrizzleUserPresenceRepository({
        database: props.database,
      }),
      liveEvents: props.liveEvents,
      authentication: props.auth.agentAuthentication,
      principals: props.servicePrincipals,
      identity: props.auth.identity,
      webOrigins: props.config.corsOrigins,
    });
  }
}
