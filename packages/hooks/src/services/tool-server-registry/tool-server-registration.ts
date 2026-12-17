import { constants } from 'node:os';

import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { ToolServerRegistry } from '#src/services/tool-server-registry/tool-server-registry.js';

const toolServerRegistrationPropsSchema = z.object({
  registry: z.custom<ToolServerRegistry>(),
  claudePid: z.int().positive(),
  log: z.custom<HookLog>(),
});

export type ToolServerRegistrationProps = z.input<
  typeof toolServerRegistrationPropsSchema
>;

const stoppingSignals = ['SIGTERM', 'SIGINT', 'SIGHUP'] as const;

/**
 * Keeps this tool server's record in `tool-servers/` for as long as the process runs. The record
 * goes when the process exits for any ordinary reason: Claude Code closing its input, a stopping
 * signal, or a crash. A signal ends the process with the exit code a shell reports for it, 128
 * plus the signal's number, whether or not the record could be written. A process killed outright
 * leaves its record behind, which readers see as not running once the process is gone, though it can
 * read as running if the operating system gives that process ID to another process within the same
 * boot. A record that can't be written or removed is logged and never stops the server.
 */
export class ToolServerRegistration {
  private readonly registry: ToolServerRegistry;
  private readonly claudePid: number;
  private readonly log: HookLog;

  constructor(props: ToolServerRegistrationProps) {
    const valid = toolServerRegistrationPropsSchema.parse(props);

    this.registry = valid.registry;
    this.claudePid = valid.claudePid;
    this.log = valid.log;
  }

  /** Writes the record, logging the failure instead of throwing when it can't be written, and arranges for the record to be removed at exit and for the process to end on a stopping signal, in either case. */
  start(): void {
    try {
      this.registry.register(this.claudePid);
    } catch (cause) {
      this.log.failure({ event: 'mcp-record', cause, now: new Date() });
    }

    process.once('exit', () => {
      this.remove();
    });
    for (const signal of stoppingSignals) {
      process.once(signal, () => {
        process.exit(128 + constants.signals[signal]);
      });
    }
  }

  private remove(): void {
    try {
      this.registry.unregister(this.claudePid);
    } catch (cause) {
      this.log.failure({ event: 'mcp-record', cause, now: new Date() });
    }
  }
}
