import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import { benchHarnessId } from '#src/messages/bench-harness-id.js';

/** Every way a `bench.command` can end: the update ran and exited cleanly, it failed or was refused, or the bench stayed busy until the wait ran out. */
export const benchCommandOutcomes = ['updated', 'failed', 'deferred'] as const;

/** How a `bench.command` went. */
export const benchCommandResult = new MessageDefinition({
  kind: 'bench.command-result',
  version: '2.0',
  payload: z.object({
    commandId: z
      .string()
      .min(1)
      .max(256)
      .describe('The `commandId` of the request this answers.'),
    harnessId: benchHarnessId,
    outcome: z
      .enum(benchCommandOutcomes)
      .describe(
        '`updated` when the update command exited with status 0. `failed` when it exited with another status, could not run, or was refused because the harness is not in the daemon allowlist or has no recognised install. `deferred` when an agent using the harness kept working until the daemon stopped waiting, so nothing ran.',
      ),
    exitStatus: z
      .int()
      .optional()
      .describe(
        "The update command's exit status. Absent when no command ran: a `deferred` update, and a refused or unstartable one.",
      ),
    outputTail: z
      .string()
      .max(4000)
      .describe(
        'The end of the command output, or the reason when no command ran, trimmed to fit. The daemon must redact secrets before sending, and Dash treats the tail as untrusted text.',
      ),
    versionAfter: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "The harness's installed version after the update, when the daemon could read it.",
      ),
  }),
});

export type BenchCommandResult = z.infer<typeof benchCommandResult.schema>;
