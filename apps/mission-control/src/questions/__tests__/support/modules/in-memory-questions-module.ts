import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ArtifactMailboxWorld } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-world.ts';
import { InMemoryAgentQuestionClosing } from '#src/questions/__tests__/support/in-memory-agent-question-closing.ts';
import { InMemoryAgentQuestionIntake } from '#src/questions/__tests__/support/in-memory-agent-question-intake.ts';
import { InMemoryAgentQuestionSettlement } from '#src/questions/__tests__/support/in-memory-agent-question-settlement.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { QuestionsModule } from '#src/questions/module.ts';

/** The questions module wired over in-memory records. */
export class InMemoryQuestionsModule {
  static of(props: {
    accounts: ServiceAccountHarness;
    questions: InMemoryAgentQuestions;
    needsYouItems: InMemoryNeedsYouItems;
    liveEvents: InProcessLiveEvents;
    artifactMailbox: ArtifactMailboxWorld;
  }): QuestionsModule {
    const { accounts, questions, needsYouItems, artifactMailbox } = props;
    return new QuestionsModule({
      authentication: accounts.auth.agentAuthentication,
      intake: new InMemoryAgentQuestionIntake({
        questions,
        items: needsYouItems,
      }),
      closing: new InMemoryAgentQuestionClosing({
        questions,
        items: needsYouItems,
      }),
      liveEvents: props.liveEvents,
      principals: accounts.repository,
      questions,
      links: questions,
      items: needsYouItems,
      settlement: new InMemoryAgentQuestionSettlement({
        questions,
        items: needsYouItems,
      }),
      identity: accounts.auth.identity,
      artifacts: artifactMailbox.world.artifacts,
      artifactComments: artifactMailbox.world.comments,
      artifactObjects: artifactMailbox.world.objects,
      artifactStore: artifactMailbox.store,
    });
  }
}
