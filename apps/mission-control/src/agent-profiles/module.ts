import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { AgentProfileRoutes } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-routes.ts';
import {
  type AgentProfileRepository,
  DrizzleAgentProfileRepository,
} from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { LiveAgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';
import { StoredOwnedAgentProfiles } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const agentProfilesModulePropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * The agents a person has set up: `GET` and `POST /api/agent-profiles`, `PATCH /api/agent-profiles/:id` and
 * `POST /api/agent-profiles/:id/archive` and `/unarchive`, each for the signed-in owner alone. Every change
 * announces `agent-profiles.updated` to the owner.
 */
export class AgentProfilesModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof agentProfilesModulePropsSchema>) {
    const props = agentProfilesModulePropsSchema.parse(input);
    const routes = new AgentProfileRoutes({
      identity: props.identity,
      profiles: new StoredOwnedAgentProfiles({
        profiles: props.profiles,
        updates: new LiveAgentProfileUpdates({ liveEvents: props.liveEvents }),
      }),
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Profiles are stored in `database`. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'identity'>;
    liveEvents: LiveEvents;
  }): AgentProfilesModule {
    return new AgentProfilesModule({
      profiles: new DrizzleAgentProfileRepository({ database: props.database }),
      identity: props.auth.identity,
      liveEvents: props.liveEvents,
    });
  }
}
