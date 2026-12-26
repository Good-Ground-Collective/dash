import { z } from 'zod';

import type { OtlpMetricsRequest } from '#src/agents/contracts/otlp-metrics-request.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { ClaudeCodeUsageReader } from '#src/agents/services/claude-code-usage-reader/claude-code-usage-reader.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const publishingAgentUsageIntakePropsSchema = z.object({
  repository: z.custom<AgentSessionUsageRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

export interface AgentUsageIntake {
  /** Keeps the usage in a harness's OpenTelemetry metrics for the sessions of the caller's key. */
  receive(props: {
    caller: AgentCaller;
    request: OtlpMetricsRequest;
  }): Promise<void>;
}

/** Publishes `agent.session.usage.updated` for each session whose totals a request changed. A request that only repeats what is already kept publishes nothing. */
export class PublishingAgentUsageIntake implements AgentUsageIntake {
  private readonly repository: AgentSessionUsageRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishingAgentUsageIntakePropsSchema>) {
    const parsed = publishingAgentUsageIntakePropsSchema.parse(props);
    this.repository = parsed.repository;
    this.liveEvents = parsed.liveEvents;
  }

  async receive(props: {
    caller: AgentCaller;
    request: OtlpMetricsRequest;
  }): Promise<void> {
    const samples = ClaudeCodeUsageReader.from(props.request);
    if (samples.length === 0) {
      return;
    }

    const changed = await this.repository.record({
      reportedBy: props.caller.principalId,
      workspaceId: props.caller.workspaceId,
      samples,
    });
    for (const totals of changed) {
      this.liveEvents.publish({
        type: 'agent.session.usage.updated',
        audience: {
          kind: 'workspace',
          workspaceId: props.caller.workspaceId,
        },
        data: z.json().parse(totals),
      });
    }
  }
}
