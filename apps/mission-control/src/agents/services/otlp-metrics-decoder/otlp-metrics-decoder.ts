import generatedRoot from '@opentelemetry/otlp-transformer/build/src/generated/root.js';
import { z } from 'zod';

import type { OtlpMetricsRequestInput } from '#src/agents/contracts/otlp-metrics-request.ts';
import { OtlpProtobufInvalidError } from '#src/agents/errors.ts';

/** A message the generated definitions decoded, passed back to them to be read out. Nothing else looks inside it. */
interface DecodedExport {
  readonly decodedExport: true;
}

interface GeneratedExportMetricsRequest {
  decode(bytes: Uint8Array): DecodedExport;
  toObject(
    message: DecodedExport,
    options: {
      longs: StringConstructor;
      enums: NumberConstructor;
      arrays: true;
    },
  ): OtlpMetricsRequestInput;
}

const exportMetricsRequestTypeSchema = z.custom<GeneratedExportMetricsRequest>(
  (value) =>
    value instanceof Function && 'decode' in value && 'toObject' in value,
);

const generatedRootSchema = z
  .object({
    opentelemetry: z.object({
      proto: z.object({
        collector: z.object({
          metrics: z.object({
            v1: z.object({
              ExportMetricsServiceRequest: exportMetricsRequestTypeSchema,
            }),
          }),
        }),
      }),
    }),
  })
  .transform(
    (root) =>
      root.opentelemetry.proto.collector.metrics.v1.ExportMetricsServiceRequest,
  );

export interface OtlpMetricsDecoder {
  /** The export in the shape OTLP/HTTP JSON gives it, so both encodings go through the same request schema. Throws `OtlpProtobufInvalidError` for bytes that aren't an export. */
  decode(bytes: Uint8Array): OtlpMetricsRequestInput;
}

/** Decodes `application/x-protobuf` exports with the OpenTelemetry project's generated OTLP definitions. 64-bit values come out as decimal strings and enums as numbers, as OTLP JSON writes them. */
export class ProtobufOtlpMetricsDecoder implements OtlpMetricsDecoder {
  private readonly requestType = generatedRootSchema.parse(generatedRoot);

  decode(bytes: Uint8Array): OtlpMetricsRequestInput {
    try {
      return this.requestType.toObject(this.requestType.decode(bytes), {
        longs: String,
        enums: Number,
        arrays: true,
      });
    } catch (cause) {
      throw new OtlpProtobufInvalidError({ cause });
    }
  }
}

export const otlpMetricsDecoder: OtlpMetricsDecoder =
  new ProtobufOtlpMetricsDecoder();
