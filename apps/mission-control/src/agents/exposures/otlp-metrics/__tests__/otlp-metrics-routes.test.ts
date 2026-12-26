import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
  otherBench,
  sessionId,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';
import { OtherWorkspaceKey } from '#src/agents/__tests__/support/workspaces/other-workspace-key.ts';
import {
  capturedSessionId,
  ClaudeCodeMetricsFixtures as metrics,
} from '#src/agents/__tests__/support/claude-code-metrics-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: AgentsHarness;

beforeEach(async () => {
  served = await AgentsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/agents/otlp/v1/metrics access', () => {
  it('answers 403 to a key without telemetry:write and keeps nothing', async () => {
    const { secret } = await served.keyFor(agent);

    const response = await served.sendMetrics({
      headers: { authorization: `Bearer ${secret}` },
      payload: metrics.json({
        points: [
          metrics.tokens({ type: 'input', value: 5, start: 0, end: 10 }),
        ],
      }),
    });

    expect(response.statusCode).toBe(403);
    await served.heartbeat({ seq: 1 });
    expect((await served.agentSessions())[0]?.usage).toBeNull();
  });

  it('answers 401 without a key', async () => {
    const response = await served.sendMetrics({
      headers: { authorization: '' },
      payload: metrics.json({ points: [] }),
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('POST /api/agents/otlp/v1/metrics joining sessions', () => {
  it('lands token usage by type and cost on the session its heartbeats describe', async () => {
    await served.heartbeat({ seq: 1 });
    await served.heartbeat({ seq: 1, sessionId: 'other-session' });

    const response = await served.sendUsage({
      points: [
        metrics.tokens({ type: 'input', value: 1200, start: 0, end: 10 }),
        metrics.tokens({ type: 'output', value: 340, start: 0, end: 10 }),
        metrics.tokens({ type: 'cacheRead', value: 9000, start: 0, end: 10 }),
        metrics.tokens({
          type: 'cacheCreation',
          value: 800,
          start: 0,
          end: 10,
        }),
        metrics.cost({ value: 0.0421, start: 0, end: 10 }),
      ],
    });

    expect(response).toEqual({ statusCode: 200, body: {} });
    const sessions = await served.agentSessions();
    expect(
      sessions.find((entry) => entry.sessionId === sessionId)?.usage,
    ).toEqual({
      inputTokens: 1200,
      outputTokens: 340,
      cacheReadTokens: 9000,
      cacheCreationTokens: 800,
      costUsd: 0.0421,
      models: ['claude-opus-4-5'],
    });
    expect(
      sessions.find((entry) => entry.sessionId === 'other-session')?.usage,
    ).toBeNull();
  });

  it('keeps usage for a session with no heartbeats yet and joins it once the session appears', async () => {
    await served.sendUsage({
      points: [
        metrics.tokens({ type: 'input', value: 70, start: 0, end: 10 }),
        metrics.cost({ value: 0.5, start: 0, end: 10 }),
      ],
    });
    expect(await served.agentSessions()).toEqual([]);

    await served.heartbeat({ seq: 1 });

    expect(await served.agentSessions()).toMatchObject([
      { sessionId, usage: { inputTokens: 70, costUsd: 0.5 } },
    ]);
  });
});

describe('POST /api/agents/otlp/v1/metrics models', () => {
  it('lists every model a session used and adds their usage together', async () => {
    await served.heartbeat({ seq: 1 });

    await served.sendUsage({
      points: [
        metrics.tokens({ type: 'input', value: 10, start: 0, end: 10 }),
        metrics.tokens({
          type: 'input',
          value: 20,
          start: 0,
          end: 10,
          model: 'claude-haiku-4-5',
        }),
      ],
    });

    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      inputTokens: 30,
      models: ['claude-haiku-4-5', 'claude-opus-4-5'],
    });
  });
});

describe('POST /api/agents/otlp/v1/metrics real exports', () => {
  it('totals the usage in the exports Claude Code 2.1.332 sent, as captured', async () => {
    await served.heartbeat({ seq: 1, sessionId: capturedSessionId });

    for (const payload of metrics.capturedExports()) {
      const response = await served.sendMetrics({ payload });
      expect(response).toEqual({ statusCode: 200, body: {} });
    }

    expect(
      (await served.agentSessions()).find(
        (entry) => entry.sessionId === capturedSessionId,
      )?.usage,
    ).toEqual({
      inputTokens: 2,
      outputTokens: 4,
      cacheReadTokens: 39400,
      cacheCreationTokens: 0,
      costUsd: 0.0003962,
      models: ['claude-haiku-5-5'],
    });
  });
});

describe('POST /api/agents/otlp/v1/metrics cumulative points without a start time', () => {
  it('replaces the earlier reading of a cumulative point that gives no start time', async () => {
    await served.heartbeat({ seq: 1 });

    for (const [end, value] of [
      [10, 100],
      [20, 400],
    ] as const) {
      await served.sendMetrics({
        payload: metrics.json({
          temporality: 2,
          points: [
            {
              ...metrics.tokens({ type: 'output', value, start: 0, end }),
              start: null,
            },
          ],
        }),
      });
    }

    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      outputTokens: 400,
    });
  });
});

describe('POST /api/agents/otlp/v1/metrics temporality', () => {
  it('adds up delta points that give no start time, each covering only its own instant', async () => {
    await served.heartbeat({ seq: 1 });

    for (const time of [10, 20]) {
      await served.sendMetrics({
        payload: metrics.json({
          points: [
            {
              ...metrics.tokens({
                type: 'output',
                value: 7,
                start: 0,
                end: time,
              }),
              start: null,
            },
          ],
        }),
      });
    }

    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      outputTokens: 14,
    });
  });

  it('adds up delta points, which each cover their own interval', async () => {
    await served.heartbeat({ seq: 1 });

    for (const [start, end, value] of [
      [0, 10, 100],
      [10, 20, 250],
      [20, 30, 50],
    ] as const) {
      await served.sendUsage({
        points: [metrics.tokens({ type: 'output', value, start, end })],
      });
    }

    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      outputTokens: 400,
    });
  });

  it('replaces the earlier reading of a cumulative point with the later one, wherever it arrives', async () => {
    await served.heartbeat({ seq: 1 });

    for (const [end, value] of [
      [10, 100],
      [30, 400],
      [20, 350],
    ] as const) {
      await served.sendUsage({
        temporality: 2,
        points: [metrics.tokens({ type: 'output', value, start: 0, end })],
      });
    }

    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      outputTokens: 400,
    });
  });
});

describe('POST /api/agents/otlp/v1/metrics what is kept', () => {
  it('counts an exporter retry once and publishes nothing for it', async () => {
    await served.heartbeat({ seq: 1 });
    const retried = {
      points: [
        metrics.tokens({ type: 'input', value: 10, start: 0, end: 10 }),
        metrics.cost({ value: 0.01, start: 0, end: 10 }),
      ],
    };

    await served.sendUsage(retried);
    await served.sendUsage(retried);

    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      inputTokens: 10,
      costUsd: 0.01,
    });
    expect(
      served.published.filter(
        (event) => event.type === 'agent.session.usage.updated',
      ),
    ).toHaveLength(1);
  });

  it('publishes agent.session.usage.updated with the session totals when they change', async () => {
    await served.sendUsage({
      points: [metrics.tokens({ type: 'input', value: 10, start: 0, end: 10 })],
    });
    await served.sendUsage({
      points: [metrics.tokens({ type: 'input', value: 5, start: 10, end: 20 })],
    });

    expect(served.published.at(-1)).toMatchObject({
      type: 'agent.session.usage.updated',
      audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
      data: { sessionId, usage: { inputTokens: 15 } },
    });
  });

  it('ignores other metrics and unknown token types, and takes the session id from the resource when a point has none', async () => {
    await served.heartbeat({ seq: 1 });

    const response = await served.sendUsage({
      otherMetrics: true,
      resourceSessionId: sessionId,
      points: [
        metrics.tokens({
          type: 'input',
          value: 9,
          start: 0,
          end: 10,
          sessionId: null,
        }),
        metrics.tokens({ type: 'unheardOf', value: 99, start: 0, end: 10 }),
      ],
    });

    expect(response.statusCode).toBe(200);
    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      inputTokens: 9,
      outputTokens: 0,
    });
  });
});

describe('POST /api/agents/otlp/v1/metrics audiences', () => {
  it('publishes the usage update to the workspace of the reporting key', async () => {
    const { headers, workspaceId } = await OtherWorkspaceKey.create({
      served,
      account: {
        ...otherBench,
        scopes: ['heartbeat:write', 'telemetry:write'],
      },
    });

    await served.sendMetrics({
      headers,
      payload: metrics.json({
        points: [
          metrics.tokens({ type: 'input', value: 10, start: 0, end: 10 }),
        ],
      }),
    });

    expect(workspaceId).not.toBe(foundingWorkspaceId);
    expect(served.published).toMatchObject([
      {
        type: 'agent.session.usage.updated',
        audience: { kind: 'workspace', workspaceId },
      },
    ]);
  });
});
