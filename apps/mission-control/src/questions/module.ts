import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { MailboxRoutes } from '#src/questions/exposures/mailbox-routes/mailbox-routes.ts';
import {
  type AgentQuestionIntakeRepository,
  DrizzleAgentQuestionIntakeRepository,
} from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import {
  type AgentQuestionClosingRepository,
  DrizzleAgentQuestionClosingRepository,
} from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { PublishingAgentQuestionIngest } from '#src/questions/services/agent-question-ingest/agent-question-ingest.ts';

const questionsModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  intake: z.custom<AgentQuestionIntakeRepository>(),
  closing: z.custom<AgentQuestionClosingRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/**
 * Questions agents ask people: `POST /api/agents/:reporterName/mailbox` takes the `agent.question`
 * messages a forwarder carries from an agent's mailbox, stores each, and attaches it to the
 * session's Needs you item, which `GET /api/needs-you` lists with the full question as `ask`. The same
 * route takes the `agent.answer` an agent sends when it got its answer in the terminal or withdrew
 * the question, and closes the question and its item. A session that ends or is lost cancels its
 * open questions.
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
        liveEvents: props.liveEvents,
        principals: props.principals,
      }),
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Questions are stored in `database`, and the Needs you items that ask for them are opened through repositories of their own on it. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'agentAuthentication'>;
    liveEvents: LiveEvents;
  }): QuestionsModule {
    const { database } = props;
    const questions = new DrizzleAgentQuestionRepository({ database });
    const items = new DrizzleNeedsYouItemRepository({ database });
    const questionItems = new DrizzleNeedsYouItemQuestions({ database });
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
        items,
        questionItems,
      }),
      liveEvents: props.liveEvents,
      principals: new DrizzleServicePrincipalRepository({ database }),
    });
  }
}
