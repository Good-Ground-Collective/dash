import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import {
  DrizzleNeedsYouItemRepository,
  type NeedsYouItemRepository,
} from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { BrowserWriteGuard } from '#src/platform/exposures/http/browser-write-guard.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { AnswerRoutes } from '#src/questions/exposures/answer-routes/answer-routes.ts';
import { MailboxRoutes } from '#src/questions/exposures/mailbox-routes/mailbox-routes.ts';
import {
  type AgentQuestionIntakeRepository,
  DrizzleAgentQuestionIntakeRepository,
} from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import {
  type AgentQuestionClosingRepository,
  DrizzleAgentQuestionClosingRepository,
} from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';
import {
  type AgentQuestionSettlementRepository,
  DrizzleAgentQuestionSettlementRepository,
} from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import {
  type AgentQuestionLinkRepository,
  DrizzleAgentQuestionLinkRepository,
} from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import {
  type AgentQuestionRepository,
  DrizzleAgentQuestionRepository,
} from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { PrincipalAgentAnswerHandoff } from '#src/questions/services/agent-answer-handoff/agent-answer-handoff.ts';
import { PublishingAgentQuestionAnswering } from '#src/questions/services/agent-question-answering/agent-question-answering.ts';
import { PublishingAgentQuestionIngest } from '#src/questions/services/agent-question-ingest/agent-question-ingest.ts';

const questionsModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  intake: z.custom<AgentQuestionIntakeRepository>(),
  closing: z.custom<AgentQuestionClosingRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  questions:
    z.custom<
      Pick<
        AgentQuestionRepository,
        'answer' | 'claimAnswered' | 'markDelivered' | 'listOpenForNeedsYouItem'
      >
    >(),
  links: z.custom<Pick<AgentQuestionLinkRepository, 'findLinked'>>(),
  items: z.custom<Pick<NeedsYouItemRepository, 'findAgentItem'>>(),
  settlement: z.custom<AgentQuestionSettlementRepository>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  webOrigins: z.array(z.string()).readonly(),
});

/**
 * Questions agents ask people: `POST /api/agents/:reporterName/mailbox` takes the `agent.question`
 * messages a forwarder carries from an agent's mailbox, stores each, and attaches it to the
 * session's Needs you item, which `GET /api/needs-you` lists with every open question as `asks`.
 * The same route takes the `agent.answer` an agent sends when it got its answer in the terminal or
 * withdrew the question, and closes the question and its item. A session that ends or is lost
 * cancels its open questions. `POST /api/needs-you/:id/answer` lets the signed-in owner answer it,
 * and the same forwarder key fetches the answer from `GET /api/agents/:reporterName/mailbox/answers`
 * and acknowledges it at `POST /api/agents/:reporterName/mailbox/answers/ack`.
 */
export class QuestionsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof questionsModulePropsSchema>) {
    const props = questionsModulePropsSchema.parse(input);
    const routes = new MailboxRoutes({
      authentication: props.authentication,
      ingest: new PublishingAgentQuestionIngest({
        intake: props.intake,
        closing: props.closing,
        questions: props.questions,
        liveEvents: props.liveEvents,
        principals: props.principals,
      }),
      handoff: new PrincipalAgentAnswerHandoff({ questions: props.questions }),
    });
    const answerRoutes = new AnswerRoutes({
      answering: new PublishingAgentQuestionAnswering({
        questions: props.questions,
        links: props.links,
        items: props.items,
        settlement: props.settlement,
        principals: props.principals,
        liveEvents: props.liveEvents,
      }),
      browserWrites: new BrowserWriteGuard({ origins: props.webOrigins }),
      identity: props.identity,
    });
    this.plugin = async (app) => {
      routes.register(app);
      answerRoutes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. The web origins that may answer are the CORS allowlist. Questions are stored in `database`, and the Needs you items that ask for them are opened through repositories of their own on it. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'agentAuthentication' | 'identity'>;
    liveEvents: LiveEvents;
    config: { corsOrigins: readonly string[] };
  }): QuestionsModule {
    const { database } = props;
    const questions = new DrizzleAgentQuestionRepository({ database });
    const items = new DrizzleNeedsYouItemRepository({ database });
    const questionItems = new DrizzleNeedsYouItemQuestions({ database });
    const links = new DrizzleAgentQuestionLinkRepository({ database });
    return new QuestionsModule({
      authentication: props.auth.agentAuthentication,
      intake: new DrizzleAgentQuestionIntakeRepository({
        database,
        questions,
        items,
        questionItems,
      }),
      closing: new DrizzleAgentQuestionClosingRepository({
        database,
        questions,
        links,
        items,
        questionItems,
      }),
      questions,
      links,
      items,
      settlement: new DrizzleAgentQuestionSettlementRepository({
        database,
        questions: links,
        items,
        questionItems,
      }),
      identity: props.auth.identity,
      webOrigins: props.config.corsOrigins,
      liveEvents: props.liveEvents,
      principals: new DrizzleServicePrincipalRepository({ database }),
    });
  }
}
