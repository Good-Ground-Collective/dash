import { z } from 'zod';

import {
  otlpMetricsRequestSchema,
  otlpMetricsResponseSchema,
} from '#src/agents/contracts/otlp-metrics-request.ts';
import { OtlpProtobufInvalidError } from '#src/agents/errors.ts';
import type { AgentUsageIntake } from '#src/agents/services/agent-usage-intake/agent-usage-intake.ts';
import {
  type OtlpMetricsDecoder,
  otlpMetricsDecoder,
} from '#src/agents/services/otlp-metrics-decoder/otlp-metrics-decoder.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const otlpMetricsRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  usage: z.custom<AgentUsageIntake>(),
  decoder: z.custom<OtlpMetricsDecoder>().default(otlpMetricsDecoder),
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
  private readonly decoder: OtlpMetricsDecoder;

  constructor(props: z.input<typeof otlpMetricsRoutesPropsSchema>) {
    const parsed = otlpMetricsRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.usage = parsed.usage;
    this.decoder = parsed.decoder;
  }

  /** Registers the route in its own scope, so the protobuf body parser applies to it alone. */
  register(app: ZodFastifyInstance): void {
    void app.register(async (scope) => {
      scope.addContentTypeParser(
        'application/x-protobuf',
        { parseAs: 'buffer' },
        (_request, body, done) => {
          try {
            done(null, this.decoder.decode(Buffer.from(body)));
          } catch (cause) {
            done(
              cause instanceof Error
                ? cause
                : new OtlpProtobufInvalidError({ cause }),
            );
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
