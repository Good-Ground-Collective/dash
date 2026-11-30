import { z } from 'zod';

export const metricsExportSchema = z.object({
  body: z.instanceof(Buffer),
  contentType: z
    .string()
    .min(1)
    .describe('`application/json` or `application/x-protobuf`, as sent.'),
  contentEncoding: z
    .string()
    .min(1)
    .optional()
    .describe('Set when the exporter compressed the body, such as `gzip`.'),
});

/** One OTLP metrics export exactly as Claude Code sent it. Every upstream gets these bytes unchanged. */
export type MetricsExport = z.output<typeof metricsExportSchema>;
