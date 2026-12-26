import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  agentNeedsYouItemSchema,
  artifactToLookAtNeedsYouItemSchema,
  needsYouItemsSchema,
} from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouSignInRequiredError } from '#src/agents/errors.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { NeedsYouAskPermissions } from '#src/agents/services/needs-you-ask-permissions/needs-you-ask-permissions.ts';
import {
  type NeedsYouDismissal,
  PublishingNeedsYouDismissal,
} from '#src/agents/services/needs-you-dismissal/needs-you-dismissal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';
import {
  OwnerOrStarterQuestionAnswerers,
  type QuestionAnswerers,
} from '#src/questions/services/question-answerers/question-answerers.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const needsYouRoutesPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  starters: z.custom<SessionStarters>(),
});

/** For a signed-in person in their active workspace, `GET /api/needs-you`: the workspace's 100 newest open items of each group, newest first: every agent item and the person's own major breaks, mentions and artifacts to look at. A lost agent's item is listed for the Agents page, which the web app leaves out of its Needs you count; `POST /api/needs-you/:id/dismiss` lets any member clear a lost agent's item for good, for everyone, or clear a request an agent of the workspace is waiting on from their own list and the agent owner's, without answering it. The same route closes one of their artifact to look at cards and answers it as a JSON body. An item of another workspace is not found. */
export class NeedsYouRoutes {
  private readonly items: NeedsYouItemRepository;
  private readonly dismissal: NeedsYouDismissal;
  private readonly members: SignedInMember;
  private readonly answerers: QuestionAnswerers;

  constructor(props: z.input<typeof needsYouRoutesPropsSchema>) {
    const parsed = needsYouRoutesPropsSchema.parse(props);
    this.items = parsed.items;
    this.dismissal = new PublishingNeedsYouDismissal({
      items: parsed.items,
      principals: parsed.principals,
      liveEvents: parsed.liveEvents,
    });
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.answerers = new OwnerOrStarterQuestionAnswerers(parsed);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/needs-you',
      { schema: { response: { 200: needsYouItemsSchema } } },
      async (request) => {
        const { userId, workspaceId } = await this.memberOf(request);
        const items = await this.items.listOpen({ userId, workspaceId });
        return {
          items: await NeedsYouAskPermissions.mark({
            items,
            userId,
            workspaceId,
            answerers: this.answerers,
          }),
        };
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
        const { userId, workspaceId } = await this.memberOf(request);
        return this.dismissal.dismiss({
          id: request.params.id,
          userId,
          workspaceId,
        });
      },
    );
  }

  private async memberOf(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new NeedsYouSignInRequiredError();
    }
    return member;
  }
}
