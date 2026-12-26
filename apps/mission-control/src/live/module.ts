import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { EventsRoutes } from '#src/live/exposures/events/events-routes.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { MembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const liveModulePropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  membershipChanges: z.custom<Pick<MembershipChanges, 'onDeparture'>>(),
  sessionCheckMilliseconds: z.int().positive().optional(),
});

/** Live updates for a signed-in person's browser over Server-Sent Events. */
export class LiveModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof liveModulePropsSchema>) {
    const props = liveModulePropsSchema.parse(input);
    const routes = new EventsRoutes({
      liveEvents: props.liveEvents,
      identity: props.identity,
      workspaces: props.workspaces,
      membershipChanges: props.membershipChanges,
      sessionCheckMilliseconds: props.sessionCheckMilliseconds,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }
}
