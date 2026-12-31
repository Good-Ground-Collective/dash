import { PublishingNeedsYouArtifactAttention } from '#src/agents/services/needs-you-artifact-attention/needs-you-artifact-attention.ts';
import type { InMemoryAgentReports } from '#src/agent-reports/__tests__/support/in-memory-agent-reports.ts';
import { AgentReportsModule } from '#src/agent-reports/module.ts';
import { StoredArtifactRenderPlanning } from '#src/artifacts/services/artifact-render-planning/artifact-render-planning.ts';
import { SharpImageThumbnails } from '#src/artifacts/services/image-thumbnails/sharp-image-thumbnails.ts';
import { ObjectThumbnailStore } from '#src/artifacts/services/thumbnail-store/object-thumbnail-store.ts';
import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { InMemoryPersonNames } from '#src/auth/__tests__/support/people/in-memory-person-names.ts';
import {
  harnessWebOrigin,
  type ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import type { MemoryModule } from '#src/memory/module.ts';
import { StoredMissionNoteIntake } from '#src/memory/services/mission-note-intake/mission-note-intake.ts';
import { StoredQuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import { ArtifactMailboxWorld } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-world.ts';
import { InMemoryAgentQuestionClosing } from '#src/questions/__tests__/support/in-memory-agent-question-closing.ts';
import { InMemoryAgentQuestionIntake } from '#src/questions/__tests__/support/in-memory-agent-question-intake.ts';
import { InMemoryAgentQuestionSettlement } from '#src/questions/__tests__/support/in-memory-agent-question-settlement.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { QuestionsModule } from '#src/questions/module.ts';
import { InMemorySessionStarters } from '#src/tasks/__tests__/support/services/in-memory-session-starters.ts';

/** The questions module wired over in-memory records. */
export class InMemoryQuestionsModule {
  static of(props: {
    accounts: ServiceAccountHarness;
    questions: InMemoryAgentQuestions;
    needsYouItems: InMemoryNeedsYouItems;
    liveEvents: InProcessLiveEvents;
    artifactMailbox: ArtifactMailboxWorld;
    missionNotes: InMemoryMissionNotes;
    agentReports: InMemoryAgentReports;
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
      people: new InMemoryPersonNames({ users: accounts.tables.user }),
      workspaces: accounts.workspaces,
      starters: new InMemorySessionStarters(),
      settlement: new InMemoryAgentQuestionSettlement({
        questions,
        items: needsYouItems,
      }),
      memory: InMemoryQuestionsModule.memory(props),
      agentReports: InMemoryQuestionsModule.reports(props.agentReports),
      identity: accounts.auth.identity,
      artifacts: artifactMailbox.world.artifacts,
      artifactComments: artifactMailbox.world.comments,
      artifactObjects: artifactMailbox.world.objects,
      artifactAttention: new PublishingNeedsYouArtifactAttention({
        cards: needsYouItems.cards,
        artifacts: artifactMailbox.world.artifacts,
        principals: accounts.repository,
        liveEvents: props.liveEvents,
      }),
      artifactPlanning: new StoredArtifactRenderPlanning({
        renders: artifactMailbox.world.renders,
        images: new SharpImageThumbnails(),
        storage: {
          store: artifactMailbox.store,
          thumbnails: new ObjectThumbnailStore({
            store: artifactMailbox.store,
          }),
        },
      }),
      thumbnailOrigin: ArtifactMailboxWorld.ORIGIN,
      artifactStore: artifactMailbox.store,
      webOrigin: harnessWebOrigin,
    });
  }

  private static reports(reports: InMemoryAgentReports): AgentReportsModule {
    return new AgentReportsModule({
      reports,
      benchStates: { find: async () => null },
    });
  }

  private static memory(props: {
    accounts: ServiceAccountHarness;
    liveEvents: InProcessLiveEvents;
    missionNotes: InMemoryMissionNotes;
  }): Pick<MemoryModule, 'notes' | 'decisions'> {
    return {
      notes: new StoredMissionNoteIntake({
        notes: props.missionNotes,
        principals: props.accounts.repository,
        liveEvents: props.liveEvents,
      }),
      decisions: new StoredQuestionDecisions({
        notes: props.missionNotes,
        liveEvents: props.liveEvents,
      }),
    };
  }
}
