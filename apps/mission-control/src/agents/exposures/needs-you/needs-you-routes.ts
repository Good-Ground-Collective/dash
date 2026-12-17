import { z } from 'zod';

import {
  agentNeedsYouItemSchema,
  artifactToLookAtNeedsYouItemSchema,
  needsYouItemsSchema,
} from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouSignInRequiredError } from '#src/agents/errors.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import {
  type NeedsYouDismissal,
  PublishingNeedsYouDismissal,
} from '#src/agents/services/needs-you-dismissal/needs-you-dismissal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const needsYouRoutesPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** For a signed-in person, `GET /api/needs-you`: the 100 newest open items of each group, newest first: every agent item and the person's own major breaks, mentions and artifacts to look at. A lost agent's item is listed for the Agents page, which the web app leaves out of its Needs you count; `POST /api/needs-you/:id/dismiss` clears one of their lost agents' items for good, and clears a request their agent is waiting on from their own list, without answering it. The same route closes one of their artifact to look at cards and answers it as a JSON body. */
export class NeedsYouRoutes {
  private readonly items: NeedsYouItemRepository;
  private readonly dismissal: NeedsYouDismissal;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof needsYouRoutesPropsSchema>) {
    const parsed = needsYouRoutesPropsSchema.parse(props);
    this.items = parsed.items;
    this.dismissal = new PublishingNeedsYouDismissal({
      items: parsed.items,
      principals: parsed.principals,
      liveEvents: parsed.liveEvents,
    });
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/needs-you',
      { schema: { response: { 200: needsYouItemsSchema } } },
      async (request) => {
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new NeedsYouSignInRequiredError();
        }
        return { items: await this.items.listOpen({ userId }) };
      },
    );

    app.post(
      '/api/needs-you/:id/dismiss',
      {
        config: RouteWrites.browser(),
        schema: {
          params: z.object({ id: z.uuid() }),
          response: {
            200: z.union([
              agentNeedsYouItemSchema,
              artifactToLookAtNeedsYouItemSchema,
            ]),
          },
        },
      },
      async (request) => {
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new NeedsYouSignInRequiredError();
        }
        return this.dismissal.dismiss({ id: request.params.id, userId });
      },
    );
  }
}
