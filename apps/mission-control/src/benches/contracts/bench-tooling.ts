import { z } from 'zod';

const benchToolSchema = z.object({
  id: z
    .string()
    .describe(
      'What this is: `bench-daemon`, or a plugin as `claude plugin list` names it, such as `flight-rules@flight-rules`.',
    ),
  installedVersion: z
    .string()
    .nullable()
    .describe(
      'The version the bench reported, or `null` when it has not reported one.',
    ),
  latestVersion: z
    .string()
    .nullable()
    .describe(
      'The latest published version, or `null` when Dash could not look it up.',
    ),
  behind: z
    .boolean()
    .nullable()
    .describe(
      'Whether the installed version is older than the latest, or `null` when either is unknown or not a version. Unknown is never reported as behind.',
    ),
});

export const benchToolingSchema = z.object({
  benchId: z.string(),
  behind: z
    .boolean()
    .nullable()
    .describe(
      '`true` when the daemon or any plugin is behind, `false` when none is behind and at least one is known to be current, and `null` when nothing could be compared.',
    ),
  daemon: benchToolSchema,
  plugins: z
    .array(benchToolSchema)
    .describe('Each plugin Dash tracks, whether or not the bench has it.'),
  dashHooksVersion: z
    .string()
    .nullable()
    .describe(
      'The dash-hooks package version the bench reported. Shown for information and never compared.',
    ),
});

export type BenchTool = z.infer<typeof benchToolSchema>;
export type BenchTooling = z.infer<typeof benchToolingSchema>;
