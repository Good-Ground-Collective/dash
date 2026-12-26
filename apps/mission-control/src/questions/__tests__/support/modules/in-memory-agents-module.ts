import type { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryAgentSessionUsage } from '#src/agents/__tests__/support/in-memory-agent-session-usage.ts';
import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { RecordedSessionSummaryRequests } from '#src/agents/__tests__/support/recorded-session-summary-requests.ts';
import { AgentsModule } from '#src/agents/module.ts';
import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryNeedsYouItemQuestions } from '#src/questions/__tests__/support/in-memory-needs-you-item-questions.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { StoredSessionQuestions } from '#src/questions/services/session-questions/stored-session-questions.ts';
import { InMemorySessionStarters } from '#src/tasks/__tests__/support/services/in-memory-session-starters.ts';

/** The agents module wired over in-memory records, which carries the Needs you items that questions open. */
export class InMemoryAgentsModule {
  static of(props: {
    accounts: ServiceAccountHarness;
    records: InMemoryAgentRecords;
    questions: InMemoryAgentQuestions;
    needsYouItems: InMemoryNeedsYouItems;
    liveEvents: InProcessLiveEvents;
  }): AgentsModule {
    const { accounts, records, questions, needsYouItems, liveEvents } = props;
    return new AgentsModule({
      authentication: accounts.auth.agentAuthentication,
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      heartbeatRepository: records,
      sessionRepository: records,
      usageRepository: new InMemoryAgentSessionUsage(),
      needsYouRepository: needsYouItems,
      liveEvents,
      principals: accounts.repository,
      summaries: new RecordedSessionSummaryRequests(),
      sessionQuestions: new StoredSessionQuestions({
        questions,
        links: questions,
        questionItems: new InMemoryNeedsYouItemQuestions({
          items: needsYouItems,
        }),
        liveEvents,
      }),
      starters: new InMemorySessionStarters(),
    });
  }
}
