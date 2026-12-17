import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { HooksConfig } from '#src/config/hooks-config.js';
import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { DashToolServer } from '#src/services/tool-server/dash-tool-server.js';
import { ToolServerRegistration } from '#src/services/tool-server-registry/tool-server-registration.js';
import { FileToolServerRegistry } from '#src/services/tool-server-registry/tool-server-registry.js';

/**
 * `dash-hooks mcp`: the local tool server Claude Code starts, offering `ask_human`,
 * `get_answer` and `publish_artifact` over stdio. Stdout carries protocol messages only; every failure goes to
 * `hooks.log`, including a failure to read its own configuration. Everything it needs is loaded
 * before the first message, because a server can run for days after the install it started from
 * has been replaced. Once it is serving, it tries to record itself in
 * `tool-servers/<Claude Code process ID>.json` in the state directory, using its parent process as
 * the Claude Code process, and removes the record when it stops (see `ToolServerRegistration`).
 * When the record can't be written it logs that and serves on, and stops the same way. When it has
 * no parent process ID to name, as in some containers, it logs that and serves on with no record
 * and no handling of its own for signals, so a signal ends it the default way. Otherwise it runs
 * until Claude Code closes its input, or stops it with SIGTERM, SIGINT or SIGHUP, which end it with
 * exit code 143, 130 or 129. It exits 1 when it can't start.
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

    const claudePid = process.ppid;
    const log = new FileHookLog({ logPath });

    McpCommand.logCrashes(log);
    try {
      const config = ToolServerConfig.fromEnvironment();
      const server = new DashToolServer({ config, log });

      serveStdio(() => server.create(), {
        onerror: (cause) => {
          log.failure({ event: 'mcp', cause, now: new Date() });
        },
      });
      McpCommand.recordRunning({ config, claudePid, log });
    } catch (cause) {
      log.failure({ event: 'mcp', cause, now: new Date() });
      process.exitCode = 1;
    }
  }

  /** A server that can't record itself, such as one with no parent process to name, is logged and keeps serving. */
  private static recordRunning(props: {
    config: ToolServerConfig;
    claudePid: number;
    log: FileHookLog;
  }): void {
    try {
      new ToolServerRegistration({
        registry: new FileToolServerRegistry({ config: props.config.hooks }),
        claudePid: props.claudePid,
        log: props.log,
      }).start();
    } catch (cause) {
      props.log.failure({ event: 'mcp-record', cause, now: new Date() });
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
