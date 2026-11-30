import { describe, expect, it } from 'vitest';

import { otlpMetricsRequestSchema } from '#src/agents/contracts/otlp-metrics-request.ts';
import { ClaudeCodeUsageReader } from '#src/agents/services/claude-code-usage-reader/claude-code-usage-reader.ts';

type Attributes = Record<string, string>;

class UsageRequests {
  static read(props: {
    metric?: string;
    resource?: Attributes;
    point: Attributes;
    value?: { asInt?: string; asDouble?: number };
  }) {
    const request = otlpMetricsRequestSchema.parse({
      resourceMetrics: [
        {
          resource: {
            attributes: UsageRequests.stringAttributes(props.resource ?? {}),
          },
          scopeMetrics: [
            {
              metrics: [
                {
                  name: props.metric ?? 'claude_code.token.usage',
                  sum: {
                    dataPoints: [
                      {
                        attributes: UsageRequests.stringAttributes(props.point),
                        startTimeUnixNano: '1000',
                        timeUnixNano: '2000',
                        ...(props.value ?? { asInt: '5' }),
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    });
    return ClaudeCodeUsageReader.from(request);
  }

  private static stringAttributes(attributes: Attributes) {
    return Object.entries(attributes).map(([key, value]) => ({
      key,
      value: { stringValue: value },
    }));
  }
}

const read = UsageRequests.read;

describe('ClaudeCodeUsageReader attributes', () => {
  it('lets a point attribute override the same-named resource attribute', () => {
    const samples = read({
      resource: { 'session.id': 'from-resource', model: 'resource-model' },
      point: {
        'session.id': 'from-point',
        model: 'point-model',
        type: 'input',
      },
    });

    expect(samples).toMatchObject([
      {
        sessionId: 'from-point',
        model: 'point-model',
        measure: 'input_tokens',
      },
    ]);
  });

  it('falls back to the resource attribute a point does not set', () => {
    const samples = read({
      resource: { 'session.id': 'from-resource' },
      point: { type: 'output' },
    });

    expect(samples).toMatchObject([
      { sessionId: 'from-resource', measure: 'output_tokens', model: '' },
    ]);
  });
});

describe('ClaudeCodeUsageReader points left out', () => {
  it('leaves out a negative value', () => {
    expect(
      read({
        point: { 'session.id': 's', type: 'input' },
        value: { asInt: '-3' },
      }),
    ).toEqual([]);
  });

  it('leaves out a point with neither asInt nor asDouble', () => {
    expect(
      read({ point: { 'session.id': 's', type: 'input' }, value: {} }),
    ).toEqual([]);
  });

  it('leaves out a point whose session id is empty or missing', () => {
    expect(read({ point: { 'session.id': '', type: 'input' } })).toEqual([]);
    expect(read({ point: { type: 'input' } })).toEqual([]);
  });
});

describe('ClaudeCodeUsageReader cost', () => {
  it('reads claude_code.cost.usage as dollars for its model and session', () => {
    const samples = read({
      metric: 'claude_code.cost.usage',
      point: { 'session.id': 'cost-session', model: 'claude-haiku-5-5' },
      value: { asDouble: 0.25 },
    });

    expect(samples).toMatchObject([
      {
        sessionId: 'cost-session',
        measure: 'cost_usd',
        model: 'claude-haiku-5-5',
        value: 0.25,
      },
    ]);
  });
});
