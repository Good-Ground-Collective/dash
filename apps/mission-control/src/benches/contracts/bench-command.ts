import {
  benchCommand,
  benchCommandResult,
  benchHarnessId,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { benchCommandStatusSchema } from '#src/benches/definitions/bench-command-statuses/bench-command-statuses.ts';

/** `bench.command` at any 1.x version. A payload carrying `command`, `commandLine` or `args` is refused. */
export const benchCommandMessageSchema = benchCommand.schema;

/** `bench.command-result` at any 2.x version. */
export const benchCommandResultMessageSchema = benchCommandResult.schema;

export type BenchCommandMessage = z.infer<typeof benchCommandMessageSchema>;
export type BenchCommandResultMessage = z.infer<
  typeof benchCommandResultMessageSchema
>;

export const benchHarnessIdSchema = benchHarnessId;

export const benchCommandRecordSchema = z.object({
  commandId: z.uuid(),
  harnessId: benchHarnessIdSchema,
  status: benchCommandStatusSchema,
  requestedAt: z.iso.datetime({ offset: true }),
  completedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('`null` while the update is pending or running.'),
  exitStatus: z
    .int()
    .nullable()
    .describe(
      "The update command's exit status, or `null` when it has not run or never ran.",
    ),
  outputTail: z
    .string()
    .nullable()
    .describe(
      'The end of what the update printed, or why it did not run. Untrusted text from the bench.',
    ),
  versionAfter: z
    .string()
    .nullable()
    .describe('The version the bench found after the update, when it could.'),
});

export type BenchCommandRecord = z.infer<typeof benchCommandRecordSchema>;

export const requestHarnessUpdateSchema = z.object({
  harnessId: benchHarnessIdSchema.describe(
    'The harness to update, as `bench.harnesses` names it, or the id of an update action (`bench-daemon` or `claude-plugins`). The bench decides what updating it runs.',
  ),
});

export const benchCommandBatchSchema = z.object({
  commands: z
    .array(benchCommandMessageSchema)
    .describe(
      'The updates the bench has been asked for and has not yet reported on, oldest first. An update the bench already holds comes again until its result is reported.',
    ),
});

export const benchHarnessMatrixSchema = z.object({
  benchId: z.string(),
  canUpdate: z
    .boolean()
    .describe(
      'Whether the bench was paired with the harness update permission. Without it Dash offers no Update button and refuses a request.',
    ),
  harnesses: z.array(
    z.object({
      id: benchHarnessIdSchema,
      installedVersion: z.string(),
      latestVersion: z
        .string()
        .nullable()
        .describe(
          'The latest release, or `null` when Dash does not know where this harness publishes one or could not reach it.',
        ),
      behind: z
        .boolean()
        .nullable()
        .describe(
          'Whether the installed version is older than the latest, or `null` when either is unknown.',
        ),
      updatable: z
        .boolean()
        .describe('Whether Dash can ask a bench to update this harness.'),
      latestCommand: benchCommandRecordSchema
        .nullable()
        .describe('The most recent update asked for, or `null` for none.'),
    }),
  ),
  actions: z
    .array(
      z.object({
        id: benchHarnessIdSchema.describe(
          'The id of an update action: `bench-daemon` or `claude-plugins`.',
        ),
        latestCommand: benchCommandRecordSchema
          .nullable()
          .describe('The most recent run asked for, or `null` for none.'),
      }),
    )
    .describe(
      'Each update action that is not a harness, whether or not it was ever asked for, so a page can show how the last run went.',
    ),
});

export type BenchHarnessMatrix = z.infer<typeof benchHarnessMatrixSchema>;
