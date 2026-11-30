import { readFileSync } from 'node:fs';

import { sessionId } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';

type MetricName = 'claude_code.token.usage' | 'claude_code.cost.usage';

/** One data point of a metric, with times as seconds after a fixed start. */
export interface ClaudeCodePoint {
  metric: MetricName;
  value: number;
  type?: string;
  model: string;
  sessionId: string | null;
  start: number | null;
  end: number;
  as: 'int' | 'double';
}

interface ExportOptions {
  points: readonly ClaudeCodePoint[];
  otherMetrics?: boolean;
  temporality?: 1 | 2;
  resourceSessionId?: string;
}

const firstSecond = 1_764_500_000;

/** The `session.id` the sanitized Claude Code 2.1.332 exports carry. */
export const capturedSessionId = '00000000-0000-4000-8000-0000000000a3';

/** OTLP/HTTP JSON as Claude Code's exporter writes it: one resource, the `com.anthropic.claude_code` scope, and `claude_code.token.usage` and `claude_code.cost.usage` sums with 64-bit times as strings. */
export class ClaudeCodeMetricsFixtures {
  /** A token usage point of `type` for `sessionId` and the default model, covering `start` to `end` seconds. */
  static tokens(props: {
    type: string;
    value: number;
    start: number;
    end: number;
    model?: string;
    sessionId?: string | null;
  }): ClaudeCodePoint {
    return {
      metric: 'claude_code.token.usage',
      type: props.type,
      value: props.value,
      model: props.model ?? 'claude-opus-4-5',
      sessionId: props.sessionId === undefined ? sessionId : props.sessionId,
      start: props.start,
      end: props.end,
      as: 'int',
    };
  }

  /** A cost point in dollars for the default session and model, covering `start` to `end` seconds. */
  static cost(props: {
    value: number;
    start: number;
    end: number;
  }): ClaudeCodePoint {
    return {
      metric: 'claude_code.cost.usage',
      value: props.value,
      model: 'claude-opus-4-5',
      sessionId,
      start: props.start,
      end: props.end,
      as: 'double',
    };
  }

  /**
   * The two exports of a short Claude Code session, as Dash receives them: one with the
   * `claude_code.session.count` metric alone, one with cost, token and active time metrics.
   * Captured from Claude Code 2.1.332 over http/json, with the user, account, organization
   * and session identifiers replaced by placeholders and everything else unchanged.
   */
  static capturedExports(): string[] {
    return [
      ClaudeCodeMetricsFixtures.capturedExport('session-count-export.json'),
      ClaudeCodeMetricsFixtures.capturedExport('usage-export.json'),
    ];
  }

  /** The request body of one export, as JSON. */
  static json(options: ExportOptions): string {
    const grouped = Object.groupBy(options.points, (point) => point.metric);
    const sums = Object.entries(grouped).map(([name, points]) =>
      ClaudeCodeMetricsFixtures.sum({
        name,
        points: points ?? [],
        temporality: options.temporality ?? 1,
      }),
    );
    const others = options.otherMetrics
      ? ClaudeCodeMetricsFixtures.otherMetrics()
      : [];
    return JSON.stringify({
      resourceMetrics: [
        {
          resource: {
            attributes: [
              ClaudeCodeMetricsFixtures.attribute(
                'service.name',
                'claude-code',
              ),
              ClaudeCodeMetricsFixtures.attribute('os.type', 'darwin'),
              ...(options.resourceSessionId === undefined
                ? []
                : [
                    ClaudeCodeMetricsFixtures.attribute(
                      'session.id',
                      options.resourceSessionId,
                    ),
                  ]),
            ],
          },
          scopeMetrics: [
            {
              scope: { name: 'com.anthropic.claude_code', version: '2.1.0' },
              metrics: [...sums, ...others],
            },
          ],
        },
      ],
    });
  }

  private static sum(props: {
    name: string;
    points: readonly ClaudeCodePoint[];
    temporality: number;
  }) {
    return {
      name: props.name,
      unit: props.name.includes('token') ? 'tokens' : 'USD',
      sum: {
        dataPoints: props.points.map((point) =>
          ClaudeCodeMetricsFixtures.dataPoint(point),
        ),
        aggregationTemporality: props.temporality,
        isMonotonic: true,
      },
    };
  }

  private static otherMetrics() {
    return [
      {
        name: 'claude_code.session.count',
        unit: 'count',
        sum: {
          dataPoints: [
            {
              attributes: [
                ClaudeCodeMetricsFixtures.attribute('session.id', 'ignored'),
              ],
              startTimeUnixNano: `${firstSecond}000000000`,
              timeUnixNano: `${firstSecond + 60}000000000`,
              asInt: '1',
            },
          ],
          aggregationTemporality: 1,
          isMonotonic: true,
        },
      },
      {
        name: 'claude_code.active_time.total',
        unit: 's',
        sum: { dataPoints: 'not an array' },
      },
    ];
  }

  private static dataPoint(point: ClaudeCodePoint) {
    const attributes = [
      ...(point.sessionId === null
        ? []
        : [ClaudeCodeMetricsFixtures.attribute('session.id', point.sessionId)]),
      ClaudeCodeMetricsFixtures.attribute('organization.id', 'org-1'),
      ClaudeCodeMetricsFixtures.attribute('terminal.type', 'ghostty'),
      ClaudeCodeMetricsFixtures.attribute('model', point.model),
      ...(point.type === undefined
        ? []
        : [ClaudeCodeMetricsFixtures.attribute('type', point.type)]),
    ];
    const startTimeUnixNano =
      point.start === null
        ? undefined
        : `${firstSecond + point.start}000000000`;
    return {
      attributes,
      startTimeUnixNano,
      timeUnixNano: `${firstSecond + point.end}000000000`,
      asDouble: point.as === 'double' ? point.value : undefined,
      asInt: point.as === 'int' ? String(point.value) : undefined,
    };
  }

  private static capturedExport(name: string): string {
    return readFileSync(
      new URL(`./claude-code-2-1-332/${name}`, import.meta.url),
      'utf8',
    );
  }

  private static attribute(key: string, value: string) {
    return { key, value: { stringValue: value } };
  }
}
