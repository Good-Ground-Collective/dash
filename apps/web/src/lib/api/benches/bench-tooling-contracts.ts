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
      'Whether the installed version is older than the latest, or `null` when either is unknown. Unknown is never behind.',
    ),
});

const outdatedSessionSchema = z.object({
  reportedBy: z.uuid(),
  sessionId: z.string(),
  reporterName: z.string().describe('The name the session reports as.'),
  harness: z.string(),
  status: z.string().describe('The status of its latest heartbeat.'),
  repository: z
    .string()
    .nullable()
    .describe('The repository it is working in, when it reported one.'),
  directory: z
    .string()
    .nullable()
    .describe('The directory it is working in, when it reported one.'),
  runningVersion: z
    .string()
    .describe('The dash-heartbeats version the session loaded.'),
  installedVersion: z
    .string()
    .describe('The dash-heartbeats version installed on the bench.'),
  updatedAt: z.iso
    .datetime({ offset: true })
    .describe('When Mission Control last heard from the session.'),
});

export const benchToolingSchema = z.object({
  benchId: z.string(),
  behind: z
    .boolean()
    .nullable()
    .describe(
      '`true` when the daemon or any plugin is behind, `false` when none is, and `null` when nothing could be compared.',
    ),
  daemon: benchToolSchema,
  plugins: z.array(benchToolSchema),
  dashHooksVersion: z
    .string()
    .nullable()
    .describe(
      'The dash-hooks version the bench reported. Shown for information and never compared.',
    ),
  outdatedSessions: z
    .array(outdatedSessionSchema)
    .describe(
      'Open sessions on this bench running a dash-heartbeats older than the bench’s installed one, most recently heard from first.',
    ),
});

export type BenchTool = z.infer<typeof benchToolSchema>;
export type OutdatedSession = z.infer<typeof outdatedSessionSchema>;
export type BenchTooling = z.infer<typeof benchToolingSchema>;
