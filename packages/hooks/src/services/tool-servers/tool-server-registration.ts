import { constants } from 'node:os';

import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { ToolServers } from '#src/services/tool-servers/tool-servers.js';

const toolServerRegistrationPropsSchema = z.object({
  toolServers: z.custom<ToolServers>(),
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
 * plus the signal's number. A process killed outright leaves its record behind, which readers see
 * as not running because the process is gone. A record that can't be written or removed is logged
 * and never stops the server.
 */
export class ToolServerRegistration {
  private readonly toolServers: ToolServers;
  private readonly claudePid: number;
  private readonly log: HookLog;

  constructor(props: ToolServerRegistrationProps) {
    const valid = toolServerRegistrationPropsSchema.parse(props);

    this.toolServers = valid.toolServers;
    this.claudePid = valid.claudePid;
    this.log = valid.log;
  }

  /** Writes the record and arranges for it to be removed. Nothing is arranged when the record could not be written. */
  start(): void {
    try {
      this.toolServers.register(this.claudePid);
    } catch (cause) {
      this.log.failure({ event: 'mcp-record', cause, now: new Date() });
      return;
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
      this.toolServers.unregister(this.claudePid);
    } catch (cause) {
      this.log.failure({ event: 'mcp-record', cause, now: new Date() });
    }
  }
}
