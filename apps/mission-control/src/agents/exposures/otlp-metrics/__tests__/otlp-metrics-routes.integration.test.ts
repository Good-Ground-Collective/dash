import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';
import {
  capturedSessionId,
  ClaudeCodeMetricsFixtures as metrics,
} from '#src/agents/__tests__/support/claude-code-metrics-fixtures.ts';
import { OtlpProtobufEncoder } from '#src/agents/services/otlp-metrics-decoder/__tests__/support/otlp-protobuf-encoder.ts';

const exportOptions = {
  points: [
    metrics.tokens({ type: 'input', value: 1200, start: 0, end: 10 }),
    metrics.tokens({ type: 'output', value: 340, start: 0, end: 10 }),
    metrics.tokens({ type: 'cacheRead', value: 9000, start: 0, end: 10 }),
    metrics.tokens({ type: 'cacheCreation', value: 800, start: 0, end: 10 }),
    metrics.cost({ value: 0.0421, start: 0, end: 10 }),
  ],
};

let served: AgentsHarness;

beforeEach(async () => {
  served = await AgentsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/agents/otlp/v1/metrics protobuf access', () => {
  it('answers 400 to protobuf bytes that are not an export and keeps nothing', async () => {
    await served.heartbeat({ seq: 1 });

    const response = await served.sendMetrics({
      contentType: 'application/x-protobuf',
      payload: Buffer.from([0x0a, 0xff, 0xff, 0xff, 0x0f, 0x01]),
    });

    expect(response.statusCode).toBe(400);
    expect((await served.agentSessions())[0]?.usage).toBeNull();
  });

  it('answers 403 to a protobuf export from a key without telemetry:write', async () => {
    const { secret } = await served.keyFor(agent);

    const response = await served.sendMetrics({
      headers: { authorization: `Bearer ${secret}` },
      contentType: 'application/x-protobuf',
      payload: OtlpProtobufEncoder.fromJson(metrics.json({ points: [] })),
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('POST /api/agents/otlp/v1/metrics protobuf', () => {
  it('stores the same usage for a protobuf export as for the equivalent JSON export', async () => {
    await served.heartbeat({ seq: 1 });
    const viaJson = await served.sendUsage(exportOptions);
    const afterJson = (await served.agentSessions())[0]?.usage;

    await served.stop();
    served = await AgentsHarness.start();
    await served.useBenchKey(bench);
    await served.heartbeat({ seq: 1 });
    const viaProtobuf = await served.sendMetrics({
      contentType: 'application/x-protobuf',
      payload: OtlpProtobufEncoder.fromJson(metrics.json(exportOptions)),
    });

    expect(viaJson).toEqual({ statusCode: 200, body: {} });
    expect(viaProtobuf).toEqual({ statusCode: 200, body: {} });
    expect(afterJson).toEqual({
      inputTokens: 1200,
      outputTokens: 340,
      cacheReadTokens: 9000,
      cacheCreationTokens: 800,
      costUsd: 0.0421,
      models: ['claude-opus-4-5'],
    });
    expect((await served.agentSessions())[0]?.usage).toEqual(afterJson);
  });
});

describe('POST /api/agents/otlp/v1/metrics protobuf from Claude Code', () => {
  it('totals the exports Claude Code 2.1.332 sent, as captured, when they arrive as protobuf', async () => {
    await served.heartbeat({ seq: 1, sessionId: capturedSessionId });

    for (const json of metrics.capturedExports()) {
      const response = await served.sendMetrics({
        contentType: 'application/x-protobuf',
        payload: OtlpProtobufEncoder.fromJson(json),
      });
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

  it('keeps cumulative points that give no start time replaced by the later reading', async () => {
    await served.heartbeat({ seq: 1 });

    for (const [end, value] of [
      [10, 100],
      [20, 400],
    ] as const) {
      await served.sendMetrics({
        contentType: 'application/x-protobuf',
        payload: OtlpProtobufEncoder.fromJson(
          metrics.json({
            temporality: 2,
            points: [
              {
                ...metrics.tokens({ type: 'output', value, start: 0, end }),
                start: null,
              },
            ],
          }),
        ),
      });
    }

    expect((await served.agentSessions())[0]?.usage).toMatchObject({
      outputTokens: 400,
    });
  });
});
