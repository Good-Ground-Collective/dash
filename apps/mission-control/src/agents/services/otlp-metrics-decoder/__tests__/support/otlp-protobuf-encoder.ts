import generatedRoot from '@opentelemetry/otlp-transformer/build/src/generated/root.js';
import { z } from 'zod';

import type { OtlpMetricsRequestInput } from '#src/agents/contracts/otlp-metrics-request.ts';

/** A message the generated definitions built, passed back to them to be written. */
interface BuiltExport {
  readonly builtExport: true;
}

interface GeneratedExportMetricsRequest {
  fromObject(properties: OtlpMetricsRequestInput): BuiltExport;
  encode(message: BuiltExport): { finish(): Uint8Array };
}

const requestType = z
  .object({
    opentelemetry: z.object({
      proto: z.object({
        collector: z.object({
          metrics: z.object({
            v1: z.object({
              ExportMetricsServiceRequest:
                z.custom<GeneratedExportMetricsRequest>(
                  (value) =>
                    value instanceof Function &&
                    'fromObject' in value &&
                    'encode' in value,
                ),
            }),
          }),
        }),
      }),
    }),
  })
  .transform(
    (root) =>
      root.opentelemetry.proto.collector.metrics.v1.ExportMetricsServiceRequest,
  )
  .parse(generatedRoot);

/** Writes an OTLP/HTTP JSON export as the protobuf bytes an `http/protobuf` exporter sends, using the OpenTelemetry project's generated OTLP definitions. */
export class OtlpProtobufEncoder {
  static fromJson(json: string): Buffer {
    return Buffer.from(
      requestType.encode(requestType.fromObject(JSON.parse(json))).finish(),
    );
  }
}
