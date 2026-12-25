import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { describe, expect, it, vi } from 'vitest';
import { viewer } from '#src/agents/__tests__/support/needs-you-viewer.ts';
import {
  AgentHeartbeatFixtures,
  everyFoundingSessionFilter,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { RecordedSessionSummaryRequests } from '#src/agents/__tests__/support/recorded-session-summary-requests.ts';
import { reportedBy } from '#src/agents/__tests__/support/watchdog-scenario.ts';
import { CallerCheckedAgentHeartbeats } from '#src/agents/services/agent-heartbeats/agent-heartbeats.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

describe('CallerCheckedAgentHeartbeats announcement failures', () => {
  it('reports a committed heartbeat successfully when its owner lookup fails', async () => {
    const failure = new Error('owner lookup failed');
    const records = new InMemoryAgentRecords();
    const liveEvents = new InProcessLiveEvents();
    const find = vi.fn().mockRejectedValue(failure);
    const needsYouItems = new InMemoryNeedsYouItems();
    const triage = new RulesNeedsYouTriage({
      repository: needsYouItems,
      liveEvents,
      principals: { find },
      questions: new RecordedSessionQuestions(),
    });
    const heartbeats = new CallerCheckedAgentHeartbeats({
      repository: records,
      liveEvents,
      triage,
      summaries: new RecordedSessionSummaryRequests(),
    });
    const caller = {
      principalId: reportedBy,
      workspaceId: foundingWorkspaceId,
      keyId: 'key',
      scopes: ['heartbeat:write' as const],
      hue: 'blue' as const,
      account: { kind: 'bench' as const, benchId: 'studio-mac' },
    };
    const message = AgentHeartbeatFixtures.message({
      status: 'question',
      question: { text: 'Which?' },
    });

    const result = await heartbeats.report({
      caller,
      reporterName: 'seth-laptop',
      message,
    });

    expect(result.outcome).toBe('created');
    expect(records.heartbeats).toHaveLength(1);
    expect(find).toHaveBeenCalledExactlyOnceWith({ id: reportedBy });
    expect(await needsYouItems.listOpen(viewer)).toMatchObject([
      { kind: 'needs_input' },
    ]);
  });
});

describe('CallerCheckedAgentHeartbeats carrying the caller hue', () => {
  it('stores and announces the session in the caller’s hue', async () => {
    const records = new InMemoryAgentRecords();
    const liveEvents = new InProcessLiveEvents();
    const announced: unknown[] = [];
    liveEvents.subscribe((event) => announced.push(event));
    const heartbeats = new CallerCheckedAgentHeartbeats({
      repository: records,
      liveEvents,
      triage: new RulesNeedsYouTriage({
        repository: new InMemoryNeedsYouItems(),
        liveEvents,
        principals: { find: vi.fn().mockResolvedValue(null) },
        questions: new RecordedSessionQuestions(),
      }),
      summaries: new RecordedSessionSummaryRequests(),
    });
    const message = AgentHeartbeatFixtures.message({});

    await heartbeats.report({
      caller: {
        principalId: reportedBy,
        workspaceId: foundingWorkspaceId,
        keyId: 'key',
        scopes: ['heartbeat:write'],
        hue: 'rose',
        account: { kind: 'bench', benchId: 'studio-mac' },
      },
      reporterName: 'seth-laptop',
      message,
    });

    expect(
      await records.listUpdatedSince(everyFoundingSessionFilter),
    ).toMatchObject([{ hue: 'rose' }]);
    expect(announced).toMatchObject([
      {
        type: 'agent.session.updated',
        data: { hue: 'rose' },
      },
    ]);
  });
});
