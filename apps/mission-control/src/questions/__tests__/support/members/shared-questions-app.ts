import { NeedsYouRoutes } from '#src/agents/exposures/needs-you/needs-you-routes.ts';
import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { DrizzlePersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { harnessWebOrigin } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DrizzleMissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import { StoredQuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { PersonQuestionRoutes } from '#src/questions/exposures/person-question-routes/person-question-routes.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import { DrizzleAgentQuestionSettlementRepository } from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { DrizzleSessionStarters } from '#src/tasks/repositories/session-starters/session-starters.ts';

/** The Needs you and person question routes over Postgres, for senders who say in headers who they are and where. */
export class SharedQuestionsApp {
  static serve(props: {
    store: AgentQuestionsDatabase;
    items: DrizzleNeedsYouItemRepository;
    liveEvents: InProcessLiveEvents;
    links: Pick<AgentQuestionLinkRepository, 'findLinked'>;
  }): Promise<ZodFastifyInstance> {
    const { store, items, liveEvents } = props;
    const { database } = store;
    const workspaces = new DrizzleWorkspaceRepository({ database });
    const starters = new DrizzleSessionStarters({ database });
    const identity = SharedQuestionsApp.identity();
    const needsYou = new NeedsYouRoutes({
      items,
      principals: new DrizzleServicePrincipalRepository({ database }),
      liveEvents,
      identity,
      workspaces,
      starters,
    });
    const questions = new PersonQuestionRoutes({
      questions: store.questions,
      links: props.links,
      items,
      settlement: new DrizzleAgentQuestionSettlementRepository({
        database,
        questions: store.links,
        items,
        questionItems: new DrizzleNeedsYouItemQuestions({ database }),
      }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      people: new DrizzlePersonNames({ database }),
      liveEvents,
      decisions: new StoredQuestionDecisions({
        notes: new DrizzleMissionNoteRepository({ database }),
        liveEvents,
      }),
      identity,
      workspaces,
      starters,
    });
    return new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        {
          plugin: async (app) => {
            needsYou.register(app);
            questions.register(app);
          },
        },
      ],
    }).build();
  }

  /** Takes who sends a request from its headers. */
  private static identity(): Pick<Identity, 'session'> {
    return {
      session: async ({ headers }) => ({
        kind: 'user',
        expiresAt: new Date(Date.now() + 60_000),
        principalId: headers.get('x-person') ?? '',
        workspaceId: headers.get('x-workspace') || null,
      }),
    };
  }
}
