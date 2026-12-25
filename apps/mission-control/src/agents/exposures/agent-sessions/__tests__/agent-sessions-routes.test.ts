import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  agent,
  AgentHeartbeatFixtures,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';
import { ClaudeCodeMetricsFixtures } from '#src/agents/__tests__/support/claude-code-metrics-fixtures.ts';
import { agentSessionsSchema } from '#src/agents/contracts/agent-session.ts';

let served: AgentsHarness;

beforeEach(async () => {
  served = await AgentsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  vi.useRealTimers();
  await served.stop();
});

describe('GET /api/agents/sessions', () => {
  it.each([
    ['an API key', true],
    ['no session', false],
  ])('answers 401 to %s', async (_label, withKey) => {
    const headers = withKey
      ? { authorization: `Bearer ${(await served.keyFor(agent)).secret}` }
      : {};

    const response = await served.sessions({ headers });

    expect(response).toMatchObject({
      statusCode: 401,
      body: { code: 'SIGN_IN_REQUIRED' },
    });
  });

  it('answers 409 to a person with no active workspace', async () => {
    const cookie = await served.accounts.signIn({
      email: 'grace@example.com',
      inNoWorkspace: true,
    });

    const response = await served.sessions({ headers: { cookie } });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'NO_ACTIVE_WORKSPACE' },
    });
  });

  it('answers 409 to a person who has left their active workspace', async () => {
    served.accounts.tables.workspaceMember.splice(0);

    const response = await served.sessions({
      headers: { cookie: served.cookie },
    });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'NO_ACTIVE_WORKSPACE' },
    });
  });
});

describe('GET /api/agents/sessions listing', () => {
  it('lists the most recently updated session first, with subagents under it even before their parent reports', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const report = async (
      payload: Parameters<typeof AgentHeartbeatFixtures.message>[0],
    ) => {
      vi.setSystemTime(Date.now() + 1000);
      await served.send(
        JSON.stringify(AgentHeartbeatFixtures.message(payload)),
      );
    };
    await report({ sessionId: 'session-a', seq: 1, agentId: 'plan-1' });
    await report({
      sessionId: 'session-b',
      seq: 1,
      summary: 'Reading',
      taskId: 'task-42',
      machine: 'studio-mac.local',
    });
    await report({ sessionId: 'session-a', seq: 2, agentId: 'plan-1' });
    await report({ sessionId: 'session-b', seq: 2 });

    const response = await served.sessions({
      headers: { cookie: served.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(agentSessionsSchema.parse(response.body)).toMatchObject({
      sessions: [
        {
          sessionId: 'session-b',
          reporterName: 'seth-laptop',
          benchId: 'studio-mac',
          harness: 'claude-code',
          parent: {
            highestSeq: 2,
            summary: 'Reading',
            taskId: 'task-42',
            machine: 'studio-mac.local',
            error: null,
          },
          subagents: [],
        },
        {
          sessionId: 'session-a',
          parent: null,
          subagents: [{ agentId: 'plan-1', highestSeq: 2 }],
        },
      ],
    });
  });
});

describe('GET /api/agents/sessions across workspaces', () => {
  it('shows a member of B none of A’s sessions or their usage', async () => {
    await served.heartbeat({ seq: 1 });
    await served.sendUsage({
      points: [
        ClaudeCodeMetricsFixtures.tokens({
          type: 'input',
          value: 1200,
          start: 0,
          end: 10,
        }),
      ],
    });
    const cookie = await served.memberOfAnotherWorkspace();

    const response = await served.sessions({ headers: { cookie } });

    expect(response).toEqual({ statusCode: 200, body: { sessions: [] } });
    await expect(served.agentSessions()).resolves.toHaveLength(1);
  });
});
