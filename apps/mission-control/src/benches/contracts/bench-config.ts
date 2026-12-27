import { z } from 'zod';

import { agentIdentifierSchema } from '#src/auth/contracts/service-account.ts';
import {
  maxOverrideNames,
  samplingIntervalLimits,
} from '#src/benches/definitions/bench-config-defaults/bench-config-defaults.ts';
import { benchOperatingSystemSchema } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';

export const benchConfigParamsSchema = z.object({
  benchId: agentIdentifierSchema.describe('The bench id of a bench account.'),
});

export const benchConfigQuerySchema = z.object({
  os: benchOperatingSystemSchema.describe(
    'The operating system the bench runs, as `bench.info` reports it. Dash starts the bench from that system’s default watch list.',
  ),
});

export const processNameSchema = z
  .string()
  .min(1)
  .max(256)
  .describe('A process name, as `bench.config` carries it.');

export const samplingIntervalSecondsSchema = z
  .int()
  .min(samplingIntervalLimits.min)
  .max(samplingIntervalLimits.max);

/** What a bench changes from the defaults, and nothing else. */
export const benchConfigOverridesSchema = z
  .object({
    added: z
      .array(processNameSchema)
      .max(maxOverrideNames)
      .transform((names) => [...new Set(names)])
      .describe('Process names watched on top of the OS defaults.'),
    removed: z
      .array(processNameSchema)
      .max(maxOverrideNames)
      .transform((names) => [...new Set(names)])
      .describe('Process names from the OS defaults that this bench skips.'),
    samplingIntervalSeconds: samplingIntervalSecondsSchema
      .nullable()
      .describe('Seconds between samples, or `null` for the default.'),
  })
  .refine(
    (overrides) =>
      !overrides.added.some((name) => overrides.removed.includes(name)),
    { message: 'A process can’t be both added and removed' },
  );

export type BenchConfigOverrides = z.output<typeof benchConfigOverridesSchema>;

export const benchSettingsSchema = z.object({
  benchId: z.string(),
  name: z.string(),
  pairerUserId: z.uuid().describe('The person who paired the bench.'),
  personal: z
    .boolean()
    .describe('Whether the bench takes only its pairer’s work.'),
  os: benchOperatingSystemSchema
    .nullable()
    .describe(
      'The operating system the bench last reported, or `null` before its daemon has asked for its config.',
    ),
  defaults: z.object({
    watchList: z
      .array(z.string())
      .nullable()
      .describe('The OS defaults, or `null` while the OS is unknown.'),
    samplingIntervalSeconds: z.int(),
  }),
  overrides: z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    samplingIntervalSeconds: z.int().nullable(),
  }),
  effective: z.object({
    watchList: z
      .array(z.string())
      .nullable()
      .describe('What the daemon watches, or `null` while the OS is unknown.'),
    samplingIntervalSeconds: z.int(),
  }),
});

export type BenchSettings = z.infer<typeof benchSettingsSchema>;

export const benchPersonalChangeSchema = z.object({
  personal: z
    .boolean()
    .describe(
      '`true` keeps the bench to its pairer’s work, and is refused while anyone else’s work on a Shared bench is unfinished. `false` shares it.',
    ),
});

export const benchSettingsListSchema = z.object({
  benches: z.array(benchSettingsSchema),
});
