import { createHash } from 'node:crypto';

import type { AgentUsageSample } from '#src/agents/contracts/agent-session-usage.ts';
import type {
  OtlpMetricsRequest,
  OtlpNumberDataPoint,
} from '#src/agents/contracts/otlp-metrics-request.ts';
import type { AgentUsageMeasure } from '#src/agents/definitions/agent-usage-measure/agent-usage-measure.ts';

const tokenMeasures = new Map<string, AgentUsageMeasure>([
  ['input', 'input_tokens'],
  ['output', 'output_tokens'],
  ['cacheRead', 'cache_read_tokens'],
  ['cacheCreation', 'cache_creation_tokens'],
]);

interface ReadablePoint {
  metricName: string;
  attributes: Record<string, string>;
  point: OtlpNumberDataPoint;
}

/** Picks the usage Dash keeps out of Claude Code's OpenTelemetry metrics: `claude_code.token.usage` by type and `claude_code.cost.usage`. Every other metric, and every point without a `session.id`, is left out. A point's attributes override its resource's. */
export class ClaudeCodeUsageReader {
  static from(request: OtlpMetricsRequest): AgentUsageSample[] {
    return [...ClaudeCodeUsageReader.points(request)].flatMap((readable) => {
      const sample = ClaudeCodeUsageReader.sample(readable);
      return sample === null ? [] : [sample];
    });
  }

  private static *points(
    request: OtlpMetricsRequest,
  ): Generator<ReadablePoint> {
    for (const resourceMetrics of request.resourceMetrics) {
      for (const scope of resourceMetrics.scopeMetrics) {
        for (const metric of scope.metrics) {
          for (const point of metric.sum?.dataPoints ?? []) {
            yield {
              metricName: metric.name,
              attributes: { ...resourceMetrics.resource, ...point.attributes },
              point,
            };
          }
        }
      }
    }
  }

  private static sample(readable: ReadablePoint): AgentUsageSample | null {
    const { metricName, attributes, point } = readable;
    const sessionId = attributes['session.id'];
    const measure = ClaudeCodeUsageReader.measure({
      metricName,
      tokenType: attributes['type'],
    });
    if (
      measure === null ||
      sessionId === undefined ||
      sessionId === '' ||
      !ClaudeCodeUsageReader.isUsableValue(point.value)
    ) {
      return null;
    }

    return {
      sessionId,
      measure,
      model: attributes['model'] ?? '',
      series: ClaudeCodeUsageReader.series(attributes),
      startTimeUnixNano: point.startTimeUnixNano,
      timeUnixNano: point.timeUnixNano,
      value: point.value,
    };
  }

  private static isUsableValue(value: number | null): value is number {
    return value !== null && value >= 0;
  }

  private static measure(props: {
    metricName: string;
    tokenType: string | undefined;
  }): AgentUsageMeasure | null {
    if (props.metricName === 'claude_code.cost.usage') {
      return 'cost_usd';
    }
    if (
      props.metricName === 'claude_code.token.usage' &&
      props.tokenType !== undefined
    ) {
      return tokenMeasures.get(props.tokenType) ?? null;
    }
    return null;
  }

  private static series(attributes: Record<string, string>): string {
    const entries = Object.entries(attributes).toSorted(([left], [right]) =>
      left.localeCompare(right),
    );
    return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
  }
}
