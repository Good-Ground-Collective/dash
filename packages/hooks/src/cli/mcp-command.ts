import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { HooksConfig } from '#src/config/hooks-config.js';
import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { DashToolServer } from '#src/services/tool-server/dash-tool-server.js';

/**
 * `dash-hooks mcp`: the local tool server Claude Code starts, offering `ask_human` and
 * `get_answer` over stdio. Stdout carries protocol messages only; every failure goes to
 * `hooks.log`, including a failure to read its own configuration. Everything it needs is loaded
 * before the first message, because a server can run for days after the install it started from
 * has been replaced. It runs until Claude Code closes its input, and exits 1 when it can't start.
 * When the state directory is not an absolute path there is nowhere safe for `hooks.log`, so it
 * writes one line to stderr and exits 1.
 */
export class McpCommand {
  static main(): void {
    const logPath = HooksConfig.logPathFromEnvironment();
    if (logPath === undefined) {
      process.stderr.write(
        'dash-hooks mcp could not start: the state directory is not an absolute path\n',
      );
      process.exitCode = 1;
      return;
    }

    const log = new FileHookLog({ logPath });

    McpCommand.logCrashes(log);
    try {
      const server = new DashToolServer({
        config: ToolServerConfig.fromEnvironment(),
        log,
      });

      serveStdio(() => server.create(), {
        onerror: (cause) => {
          log.failure({ event: 'mcp', cause, now: new Date() });
        },
      });
    } catch (cause) {
      log.failure({ event: 'mcp', cause, now: new Date() });
      process.exitCode = 1;
    }
  }

  private static logCrashes(log: FileHookLog): void {
    const crash = (cause: unknown) => {
      log.failure({ event: 'mcp', cause, now: new Date() });
      process.exit(1);
    };

    process.once('uncaughtException', crash);
    process.once('unhandledRejection', crash);
  }
}
