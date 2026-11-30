import { createHash } from 'node:crypto';

import type { AgentUsageSample } from '#src/agents/contracts/agent-session-usage.ts';
import type { OtlpMetricsRequest } from '#src/agents/contracts/otlp-metrics-request.ts';
import type { AgentUsageMeasure } from '#src/agents/definitions/agent-usage-measure/agent-usage-measure.ts';

const tokenMeasures = new Map<string, AgentUsageMeasure>([
  ['input', 'input_tokens'],
  ['output', 'output_tokens'],
  ['cacheRead', 'cache_read_tokens'],
  ['cacheCreation', 'cache_creation_tokens'],
]);

/** Picks the usage Dash keeps out of Claude Code's OpenTelemetry metrics: `claude_code.token.usage` by type and `claude_code.cost.usage`. Every other metric, and every point without a `session.id`, is left out. A point's attributes override its resource's. */
export class ClaudeCodeUsageSamples {
  static from(request: OtlpMetricsRequest): AgentUsageSample[] {
    const samples: AgentUsageSample[] = [];
    for (const resourceMetrics of request.resourceMetrics) {
      const metrics = resourceMetrics.scopeMetrics.flatMap(
        (scope) => scope.metrics,
      );
      for (const metric of metrics) {
        for (const point of metric.sum?.dataPoints ?? []) {
          const attributes = {
            ...resourceMetrics.resource,
            ...point.attributes,
          };
          const sessionId = attributes['session.id'];
          const measure = ClaudeCodeUsageSamples.measure({
            metricName: metric.name,
            tokenType: attributes['type'],
          });
          if (
            measure !== null &&
            point.value !== null &&
            point.value >= 0 &&
            sessionId !== undefined &&
            sessionId !== ''
          ) {
            samples.push({
              sessionId,
              measure,
              model: attributes['model'] ?? '',
              series: ClaudeCodeUsageSamples.series(attributes),
              startTimeUnixNano: point.startTimeUnixNano,
              timeUnixNano: point.timeUnixNano,
              value: point.value,
            });
          }
        }
      }
    }
    return samples;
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
