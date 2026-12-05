import { z } from 'zod';

import {
  otlpMetricsRequestSchema,
  otlpMetricsResponseSchema,
} from '#src/agents/contracts/otlp-metrics-request.ts';
import type { AgentUsageIntake } from '#src/agents/services/agent-usage-intake/agent-usage-intake.ts';
import { otlpMetricsDecoder } from '#src/agents/services/otlp-metrics-decoder/otlp-metrics-decoder.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const otlpMetricsRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  usage: z.custom<AgentUsageIntake>(),
});

/**
 * `POST /api/agents/otlp/v1/metrics`, for a service account key with `telemetry:write`. An OTLP
 * exporter pointed at `<mission control>/api/agents/otlp` appends this path itself. It takes
 * OTLP/HTTP as `application/json` or `application/x-protobuf`; both become the same request, so the
 * same usage is kept. Bytes that aren't a protobuf export answer 400.
 */
export class OtlpMetricsRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly usage: AgentUsageIntake;

  constructor(props: z.input<typeof otlpMetricsRoutesPropsSchema>) {
    const parsed = otlpMetricsRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.usage = parsed.usage;
  }

  /** Registers the route in its own scope, so the protobuf body parser applies to it alone. */
  register(app: ZodFastifyInstance): void {
    void app.register(async (scope) => {
      scope.addContentTypeParser(
        'application/x-protobuf',
        { parseAs: 'buffer' },
        (_request, body, done) => {
          try {
            done(null, otlpMetricsDecoder.decode(Buffer.from(body)));
          } catch (error) {
            // SAFETY: the decoder throws only `OtlpProtobufInvalidError`, an `Error`.
            done(error as Error);
          }
        },
      );
      this.route(scope);
    });
  }

  private route(app: ZodFastifyInstance): void {
    app.post(
      '/api/agents/otlp/v1/metrics',
      {
        config: RouteWrites.machine(
          'An agent forwarder sends OTLP metrics with a telemetry:write API key.',
        ),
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
