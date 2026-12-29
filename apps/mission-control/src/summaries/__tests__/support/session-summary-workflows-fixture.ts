import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { DBOS, DBOSClient } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { expect, vi } from 'vitest';

import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import {
  ReporterOwners,
  reporterOwnerId,
} from '#src/agents/__tests__/support/reporter-owners.ts';
import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { CallerCheckedAgentHeartbeats } from '#src/agents/services/agent-heartbeats/agent-heartbeats.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { reportedBy } from '#src/agents/__tests__/support/watchdog-scenario.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import {
  InMemorySummarySettings,
  InMemorySummarySpend,
} from '#src/summaries/__tests__/support/in-memory-summaries.ts';
import { OpenAiSessionSummarizer } from '#src/summaries/services/session-summarizer/session-summarizer.ts';
import { DbosSessionSummaryWorkflows } from '#src/summaries/services/session-summary-workflows/session-summary-workflows.ts';
import { SpendSummaryBudget } from '#src/summaries/services/summary-budget/summary-budget.ts';

export const settle = { timeout: 15_000, interval: 100 };
export const summaryPrices = {
  inputUsdPerMTok: 0.1,
  cachedInputUsdPerMTok: 0.01,
  outputUsdPerMTok: 0.5,
};
export { reporterOwnerId, reportedBy };

/** The session summary workflows over in-memory storage on a DBOS runtime of its own, with the provider played by `FakeOpenAi`. */
export class SessionSummaryWorkflowsFixture {
  readonly openai = new FakeOpenAi();
  readonly sessions = new InMemoryAgentRecords();
  readonly settings = new InMemorySummarySettings();
  readonly spend = new InMemorySummarySpend();
  readonly liveEvents = new InProcessLiveEvents();
  readonly workflows: DbosSessionSummaryWorkflows;
  events: LiveEvent[] = [];
  private readonly owners = ReporterOwners.of([reportedBy]);
  private readonly principals = {
    find: async (props: { id: string }) => (await this.owners).find(props),
  };
  private runtime: DbosWorkflowRuntime | undefined;
  private systemDatabaseUrl: string | undefined;
  private unsubscribe: (() => void) | undefined;

  constructor(props: { timeoutMs?: number } = {}) {
    const summarizer = new OpenAiSessionSummarizer({
      client: this.openai.client(
        props.timeoutMs === undefined ? {} : { timeoutMs: props.timeoutMs },
      ),
      settings: {
        model: 'gpt-test',
        prices: summaryPrices,
        maxOutputTokens: 400,
      },
    });
    this.workflows = new DbosSessionSummaryWorkflows({
      sessions: this.sessions,
      principals: this.principals,
      settings: this.settings,
      spend: this.spend,
      liveEvents: this.liveEvents,
      debounceSeconds: 0.3,
      attempts: { max: 3, intervalSeconds: 0, backoffRate: 1 },
      generation: {
        summarizer,
        budget: new SpendSummaryBudget({
          spend: this.spend,
          timeZones: new FixedWorkspaceTimeZones({
            fallback: 'America/New_York',
          }),
          workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
          worstCaseMicroUsd: summarizer.worstCaseCostMicroUsd(),
        }),
      },
    });
  }

  async launch(props: { databaseUrl: string; database: string }) {
    const url = new URL(props.databaseUrl);
    const server = new pg.Client({ connectionString: url.toString() });
    await server.connect();
    try {
      await server.query(
        `drop database if exists ${props.database} with (force)`,
      );
    } finally {
      await server.end();
    }
    url.pathname = `/${props.database}`;
    this.systemDatabaseUrl = url.toString();
    this.workflows.registerWorkflows();
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await this.workflows.activate();
  }

  begin(): void {
    this.events = [];
    this.unsubscribe = this.liveEvents.subscribe((event) =>
      this.events.push(event),
    );
    this.spend.recorded.length = 0;
    this.openai.requests.length = 0;
  }

  end(): void {
    this.unsubscribe?.();
  }

  async stop(): Promise<void> {
    await this.runtime?.shutdown();
  }

  /** Records spend of the whole default budget in the founding workspace. */
  async useUpBudget(): Promise<void> {
    await this.spend.record({
      workspaceId: foundingWorkspaceId,
      userId: reporterOwnerId,
      status: 'written',
      model: 'gpt-test',
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: 5_000_000,
      spentAt: new Date(),
    });
  }

  async enableFor(userId: string): Promise<void> {
    await this.settings.setEnabled({ userId, enabled: true });
  }

  /** Stores a finished turn for a new session that said `summary`, the way the heartbeat repository would, and answers its state. */
  async finishTurn(props: {
    sessionId: string;
    seq?: number;
    summary: string;
    workspaceId?: string;
  }): Promise<AgentSessionState> {
    const recorded = await this.sessions.record({
      reporterName: 'seth-laptop',
      benchId: null,
      reportedBy,
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      hue: 'blue',
      message: AgentHeartbeatFixtures.message({
        sessionId: props.sessionId,
        seq: props.seq ?? 0,
        status: 'complete',
        summary: props.summary,
      }),
    });
    if (recorded.session === null) {
      throw new TypeError('Expected the heartbeat to move the session');
    }
    return recorded.session;
  }

  /** Reports a finishing heartbeat through the real heartbeat service, which queues the summary after it commits. */
  async report(props: { sessionId: string; summary: string }) {
    const heartbeats = new CallerCheckedAgentHeartbeats({
      repository: this.sessions,
      liveEvents: this.liveEvents,
      triage: new RulesNeedsYouTriage({
        repository: new InMemoryNeedsYouItems(),
        liveEvents: this.liveEvents,
        principals: this.principals,
        questions: new RecordedSessionQuestions(),
      }),
      summaries: this.workflows,
    });
    return heartbeats.report({
      caller: {
        principalId: reportedBy,
        workspaceId: foundingWorkspaceId,
        keyId: 'key',
        scopes: ['heartbeat:write'],
        hue: 'blue',
        account: { kind: 'bench', benchId: 'studio-mac' },
      },
      reporterName: 'seth-laptop',
      message: AgentHeartbeatFixtures.message({
        sessionId: props.sessionId,
        status: 'complete',
        summary: props.summary,
      }),
    });
  }

  async stateOf(sessionId: string): Promise<AgentSessionState | null> {
    return this.sessions.findOwn({ reportedBy, sessionId });
  }

  /** Queues a summary with no workspace, as a run queued with only its session's key is. */
  async queueWithoutWorkspace(props: {
    reportedBy: string;
    sessionId: string;
  }): Promise<void> {
    if (this.systemDatabaseUrl === undefined) {
      throw new TypeError('Launch the fixture before queueing a summary');
    }
    const client = await DBOSClient.create({
      systemDatabaseUrl: this.systemDatabaseUrl,
      systemDatabaseSchemaName: 'dbos',
    });
    try {
      await client.enqueue(
        { workflowName: 'sessionSummarise', queueName: 'session-summary' },
        props.reportedBy,
        props.sessionId,
      );
    } finally {
      await client.destroy();
    }
  }

  async untilSettled(): Promise<void> {
    await vi.waitFor(async () => {
      const unfinished = await DBOS.listWorkflows({
        status: ['ENQUEUED', 'PENDING', 'DELAYED'],
      });
      expect(unfinished).toHaveLength(0);
    }, settle);
  }
}
