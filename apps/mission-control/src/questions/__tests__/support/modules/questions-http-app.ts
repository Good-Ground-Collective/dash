import type { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import type { ArtifactsModule } from '#src/artifacts/module.ts';
import {
  harnessWebOrigin,
  type ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { InMemoryAgentsModule } from '#src/questions/__tests__/support/modules/in-memory-agents-module.ts';
import type { QuestionsModule } from '#src/questions/module.ts';
import { RendererModule } from '#src/renderer/module.ts';

/** The Fastify app of auth, agents, artifacts, questions and the renderer over in-memory records. */
export class QuestionsHttpApp {
  static build(props: {
    accounts: ServiceAccountHarness;
    records: InMemoryAgentRecords;
    questions: InMemoryAgentQuestions;
    needsYouItems: InMemoryNeedsYouItems;
    liveEvents: InProcessLiveEvents;
    artifactsModule: ArtifactsModule;
    questionsModule: QuestionsModule;
  }): Promise<ZodFastifyInstance> {
    const { accounts, artifactsModule, questionsModule } = props;
    return new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        InMemoryAgentsModule.of({
          accounts,
          records: props.records,
          questions: props.questions,
          needsYouItems: props.needsYouItems,
          liveEvents: props.liveEvents,
        }),
        artifactsModule,
        questionsModule,
        RendererModule.on({
          auth: accounts.auth,
          artifacts: artifactsModule,
          verdicts: questionsModule.artifactVerdicts,
        }),
      ],
    }).build();
  }
}
