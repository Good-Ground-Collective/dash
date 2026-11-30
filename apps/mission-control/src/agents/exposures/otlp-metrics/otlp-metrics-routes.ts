import { z } from 'zod';

import {
  otlpMetricsRequestSchema,
  otlpMetricsResponseSchema,
} from '#src/agents/contracts/otlp-metrics-request.ts';
import type { AgentUsageIntake } from '#src/agents/services/agent-usage-intake/agent-usage-intake.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const otlpMetricsRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  usage: z.custom<AgentUsageIntake>(),
});

/**
 * `POST /api/agents/otlp/v1/metrics`, for a service account key with `telemetry:write`. An OTLP
 * exporter pointed at `<mission control>/api/agents/otlp` appends this path itself. It takes
 * OTLP/HTTP JSON only: protobuf answers 415, so set `OTEL_EXPORTER_OTLP_PROTOCOL=http/json`.
 */
export class OtlpMetricsRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly usage: AgentUsageIntake;

  constructor(props: z.input<typeof otlpMetricsRoutesPropsSchema>) {
    const parsed = otlpMetricsRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.usage = parsed.usage;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/agents/otlp/v1/metrics',
      {
        onRequest: this.authentication.require('telemetry:write'),
        schema: {
          body: otlpMetricsRequestSchema,
          response: { 200: otlpMetricsResponseSchema },
        },
      },
      async (request) => {
        await this.usage.receive({
          caller: this.authentication.caller(request),
          request: request.body,
        });
        return {};
      },
    );
  }
}
