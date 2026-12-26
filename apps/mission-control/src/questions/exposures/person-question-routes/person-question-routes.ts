import { z } from 'zod';

import type { AgentItemFinder } from '#src/agents/repositories/needs-you-items/needs-you-item-lookup.ts';
import type { PersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { QuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { AnswerRoutes } from '#src/questions/exposures/answer-routes/answer-routes.ts';
import { QuestionRoutes } from '#src/questions/exposures/question-routes/question-routes.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import type { AgentQuestionSettlementRepository } from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';
import { PublishingAgentQuestionAnswering } from '#src/questions/services/agent-question-answering/agent-question-answering.ts';
import { OwnerOrStarterQuestionAnswerers } from '#src/questions/services/question-answerers/question-answerers.ts';
import { WorkspaceQuestionReading } from '#src/questions/services/question-reading/question-reading.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const personQuestionRoutesPropsSchema = z.object({
  questions:
    z.custom<Pick<AgentQuestionRepository, 'answer' | 'findInWorkspace'>>(),
  links: z.custom<Pick<AgentQuestionLinkRepository, 'findLinked'>>(),
  items: z.custom<Pick<AgentItemFinder, 'findAgentItem'>>(),
  settlement: z.custom<AgentQuestionSettlementRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  people: z.custom<PersonNames>(),
  liveEvents: z.custom<LiveEvents>(),
  decisions: z.custom<QuestionDecisions>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  starters: z.custom<SessionStarters>(),
});

/** The routes a signed-in person reads and answers their workspace's questions through. */
export class PersonQuestionRoutes {
  private readonly answers: AnswerRoutes;
  private readonly reads: QuestionRoutes;

  constructor(input: z.input<typeof personQuestionRoutesPropsSchema>) {
    const props = personQuestionRoutesPropsSchema.parse(input);
    const { identity, workspaces, questions } = props;
    const answerers = new OwnerOrStarterQuestionAnswerers(props);
    this.answers = new AnswerRoutes({
      answering: new PublishingAgentQuestionAnswering({
        questions,
        links: props.links,
        items: props.items,
        settlement: props.settlement,
        principals: props.principals,
        liveEvents: props.liveEvents,
        decisions: props.decisions,
        answerers,
      }),
      identity,
      workspaces,
    });
    this.reads = new QuestionRoutes({
      reading: new WorkspaceQuestionReading({
        questions,
        people: props.people,
        answerers,
      }),
      identity,
      workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    this.answers.register(app);
    this.reads.register(app);
  }
}
