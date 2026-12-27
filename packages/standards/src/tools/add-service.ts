import { z } from 'zod';

import { sandboxServiceReplyFields as fields } from '#src/messages/sandbox/service-reply.js';
import { sandboxServiceRequest } from '#src/messages/sandbox/service-request.js';
import { knownSandboxServiceRefusals } from '#src/messages/sandbox/service-vocabulary.js';
import { ToolDefinition } from '#src/tools/tool-definition.js';

/** The states of an `add_service` call: the service runs, it was refused, or the daemon has not answered yet. */
export const addServiceStatuses = ['started', 'refused', 'queued'] as const;

/** Why `add_service` is refused today: the daemon's reasons, and the tool's own `not-a-task` for a session that is not a task. */
export const knownAddServiceRefusals = [
  ...knownSandboxServiceRefusals,
  'not-a-task',
] as const;

/** Starts a service beside a boxed task: an optional service of the repository's stack file, or one the bench offers itself from its catalog. */
export const addService = new ToolDefinition({
  name: 'add_service',
  version: '1.0',
  input: sandboxServiceRequest.payload.pick({ service: true, reason: true }),
  output: z.object({
    status: z
      .enum(addServiceStatuses)
      .describe(
        '`started` when the service runs, with `host` and `port`. `refused` with the `reason`. `queued` when the daemon has not answered yet.',
      ),
    host: fields.host
      .optional()
      .describe(
        'Set when `status` is `started`: the host name to reach the service at.',
      ),
    port: fields.port
      .optional()
      .describe(
        'Set when `status` is `started`: the port the service listens on.',
      ),
    reason: fields.reason
      .meta({ examples: [...knownAddServiceRefusals] })
      .optional()
      .describe(
        'Set when `status` is `refused`: why. Open: a known value such as `unknown-service` or `not-a-task`, or a newer one.',
      ),
    issues: fields.issues
      .optional()
      .describe('Set when `status` is `refused`: the problems found.'),
  }),
});

export type AddServiceInput = z.input<typeof addService.input>;

export type AddServiceOutput = z.infer<typeof addService.output>;
