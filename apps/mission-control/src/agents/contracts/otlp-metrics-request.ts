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

const rawNumberDataPointSchema = z
  .object({
    attributes: attributesSchema,
    startTimeUnixNano: unixNanoSchema
      .optional()
      .describe(
        'When the interval began. Absent or zero when the exporter gives none; the sum then decides what the point covers.',
      ),
    timeUnixNano: unixNanoSchema,
    asInt: int64Schema.optional(),
    asDouble: z.number().optional(),
  })
  .transform(({ asInt, asDouble, ...point }) => ({
    ...point,
    value: asInt ?? asDouble ?? null,
  }));

const cumulativeTemporality = 2;

export interface OtlpNumberDataPoint {
  attributes: Record<string, string>;
  startTimeUnixNano: bigint;
  timeUnixNano: bigint;
  value: number | null;
}

/** A sum of number points. A point that gives no start, or zero, is placed by the sum's temporality: a delta point covers only its own instant, so it adds up with the others, while a cumulative point is one running total, so its readings share a start and the latest replaces the rest. */
const sumSchema = z
  .object({
    dataPoints: z.array(rawNumberDataPointSchema).default([]),
    aggregationTemporality: z
      .number()
      .int()
      .optional()
      .catch(undefined)
      .describe(
        '1 is delta, 2 is cumulative. Absent or unspecified is read as delta, which is what Claude Code exports by default.',
      ),
  })
  .transform(({ dataPoints, aggregationTemporality }): OtlpNumberDataPoint[] =>
    dataPoints.map(({ startTimeUnixNano, ...point }) => {
      const given =
        startTimeUnixNano === undefined || startTimeUnixNano === 0n
          ? undefined
          : startTimeUnixNano;
      if (given !== undefined) {
        return { ...point, startTimeUnixNano: given };
      }
      return {
        ...point,
        startTimeUnixNano:
          aggregationTemporality === cumulativeTemporality
            ? 0n
            : point.timeUnixNano,
      };
    }),
  );

const metricSchema = z.object({
  name: z.string(),
  sum: sumSchema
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

/** An export as OTLP/HTTP JSON writes it, before `otlpMetricsRequestSchema` reads it. */
export type OtlpMetricsRequestInput = z.input<typeof otlpMetricsRequestSchema>;

/** The OTLP/HTTP answer when every point was accepted. */
export const otlpMetricsResponseSchema = z.object({});
