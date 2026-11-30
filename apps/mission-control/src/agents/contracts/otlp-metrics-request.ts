import { z } from 'zod';

const unixNanoSchema = z
  .union([z.string().regex(/^\d+$/u), z.number().int().nonnegative()])
  .transform((value) => BigInt(value))
  .describe(
    'Nanoseconds since the Unix epoch. OTLP JSON writes 64-bit integers as strings.',
  );

const int64Schema = z
  .union([z.string().regex(/^-?\d+$/u), z.number().int()])
  .transform((value) => Number(value));

const attributesSchema = z
  .array(
    z.object({
      key: z.string(),
      value: z
        .object({
          stringValue: z.string().optional(),
          intValue: int64Schema.optional(),
          doubleValue: z.number().optional(),
          boolValue: z.boolean().optional(),
        })
        .optional(),
    }),
  )
  .default([])
  .transform((list) =>
    Object.fromEntries(
      list.flatMap(({ key, value }) => {
        const scalar =
          value?.stringValue ??
          value?.intValue ??
          value?.doubleValue ??
          value?.boolValue;
        return scalar === undefined ? [] : [[key, String(scalar)] as const];
      }),
    ),
  )
  .describe(
    'Key-value attributes, flattened to text. Nested values are left out.',
  );

const numberDataPointSchema = z
  .object({
    attributes: attributesSchema,
    startTimeUnixNano: unixNanoSchema
      .optional()
      .describe(
        'When the interval began. A point that gives none, or zero, is taken to cover only its own instant, so it never shares an interval with another point.',
      ),
    timeUnixNano: unixNanoSchema,
    asInt: int64Schema.optional(),
    asDouble: z.number().optional(),
  })
  .transform(({ asInt, asDouble, startTimeUnixNano, ...point }) => ({
    ...point,
    startTimeUnixNano:
      startTimeUnixNano === undefined || startTimeUnixNano === 0n
        ? point.timeUnixNano
        : startTimeUnixNano,
    value: asInt ?? asDouble ?? null,
  }));

export type OtlpNumberDataPoint = z.infer<typeof numberDataPointSchema>;

const metricSchema = z.object({
  name: z.string(),
  sum: z
    .object({ dataPoints: z.array(numberDataPointSchema).default([]) })
    .optional()
    .catch(undefined)
    .describe(
      'Only a sum’s points are read. A metric whose points do not parse is ignored, not rejected, so one odd metric never costs a batch the metrics Dash keeps.',
    ),
});

const resourceMetricsSchema = z.object({
  resource: z
    .object({ attributes: attributesSchema })
    .optional()
    .transform((resource) => resource?.attributes ?? {}),
  scopeMetrics: z
    .array(z.object({ metrics: z.array(metricSchema).default([]) }))
    .default([]),
});

/** An OTLP/HTTP JSON `ExportMetricsServiceRequest`, reduced to what Dash reads. Fields it doesn't read are accepted and dropped. */
export const otlpMetricsRequestSchema = z.object({
  resourceMetrics: z.array(resourceMetricsSchema).default([]),
});

export type OtlpMetricsRequest = z.infer<typeof otlpMetricsRequestSchema>;

/** The OTLP/HTTP answer when every point was accepted. */
export const otlpMetricsResponseSchema = z.object({});
