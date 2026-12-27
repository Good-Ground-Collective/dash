import { z } from 'zod';

export const benchOperatingSystemSchema = z.enum(['darwin', 'linux']);

export const benchOverridesSchema = z.object({
  added: z
    .array(z.string())
    .describe('Process names watched on top of the OS defaults.'),
  removed: z
    .array(z.string())
    .describe('Process names from the OS defaults the bench skips.'),
  samplingIntervalSeconds: z
    .int()
    .nullable()
    .describe('Seconds between samples, or `null` for the default.'),
});

export const benchSettingsSchema = z.object({
  benchId: z.string(),
  name: z.string(),
  pairerUserId: z.string().describe('The person who paired the bench.'),
  personal: z
    .boolean()
    .describe('Whether the bench takes only its pairer’s work.'),
  os: benchOperatingSystemSchema
    .nullable()
    .describe('`null` until the bench’s daemon has asked for its config.'),
  defaults: z.object({
    watchList: z.array(z.string()).nullable(),
    samplingIntervalSeconds: z.int(),
  }),
  overrides: benchOverridesSchema,
  effective: z.object({
    watchList: z.array(z.string()).nullable(),
    samplingIntervalSeconds: z.int(),
  }),
});

/** `GET /api/benches/settings` on Mission Control: the benches of the person's active workspace. */
export const benchSettingsListSchema = z.object({
  benches: z.array(benchSettingsSchema),
});

export type BenchOperatingSystem = z.infer<typeof benchOperatingSystemSchema>;
export type BenchOverrides = z.infer<typeof benchOverridesSchema>;
export type BenchSettings = z.infer<typeof benchSettingsSchema>;
