import { text } from 'node:stream/consumers';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { TeeConfig } from '#src/config/tee-config.js';
import { HookArgumentParser } from '#src/contracts/hook-argument-parser.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { AskInterrupt } from '#src/services/dash-ask-router/ask-interrupt.js';
import { MailboxDashAskRouter } from '#src/services/dash-ask-router/dash-ask-router.js';
import { FileHeartbeatHook } from '#src/services/heartbeat-hook/heartbeat-hook.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxOutbox } from '#src/services/mailbox-outbox/mailbox-outbox.js';
import { MetricsTeeLauncher } from '#src/services/metrics-tee-launcher/metrics-tee-launcher.js';
import { BestEffortReaderLeaseRefresh } from '#src/services/reader-lease/reader-lease-refresh.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

/**
 * The `dash-hooks <event> [--harness claude-code|codex]` command a harness runs for each hook. It
 * always exits 0 and prints nothing, except when it answers a plain `AskUserQuestion` for Dash
 * (see `MailboxDashAskRouter`). After writing a heartbeat, or finding an envelope waiting in a session mailbox, it starts the relay if none is
 * running, and the metrics tee too when `hooks.json` has a `tee` section. `dash-hooks relay` and
 * `dash-hooks tee` run those themselves. `dash-hooks away [on|off]` shows or sets "I'm away". `dash-hooks await` is not a hook: it waits for an answer
 * for as long as it is asked to, so it runs before the deadline below is armed. `dash-hooks artifact`
 * hands a file to Dash as an `agent.artifact`, and `dash-hooks --help` lists the commands.
 */
export class DashHooksCommand {
  /** A hook that is still running after this long gives up, so a stuck disk can't hold up the agent's turn. */
  static readonly DEADLINE_MS = 5_000;

  static async main(args: readonly string[]): Promise<void> {
    if (args[0] === 'relay') {
      const relay = await import('#src/cli/relay-command.js');
      await relay.RelayCommand.main();
      return;
    }
    if (args[0] === 'await') {
      const awaiting = await import('#src/cli/await-command.js');
      await awaiting.AwaitCommand.main(args);
      return;
    }
    if (args[0] === 'away') {
      const away = await import('#src/cli/away-command.js');
      await away.AwayCommand.main(args);
      return;
    }
    if (args[0] === 'tee') {
      const tee = await import('#src/cli/tee-command.js');
      await tee.TeeCommand.main();
      return;
    }
    if (await DashHooksCommand.runManualCommand(args)) {
      return;
    }

    const deadline = setTimeout(
      () => process.exit(0),
      DashHooksCommand.DEADLINE_MS,
    );
    deadline.unref();

    const event = HookArgumentParser.command(args);

    try {
      const { command, harness } = HookArgumentParser.parse(args);
      const stdin = process.stdin.isTTY ? '' : await text(process.stdin);
      const config = HooksConfig.fromEnvironment();
      const hook = new FileHeartbeatHook({ config });
      const heartbeat = await hook.handle({
        command,
        harness,
        stdin,
        now: new Date(),
      });
      await DashHooksCommand.serveRelay({
        config,
        wroteHeartbeat: heartbeat !== undefined,
      });
      await DashHooksCommand.routeAsk({
        config,
        invocation: { command, harness, stdin },
        deadline,
      });
    } catch (cause) {
      DashHooksCommand.logFailure(event, cause);
    }

    process.exitCode = 0;
  }

  /** Runs `artifact` or `--help`, which a person or agent types rather than a harness; false for anything else. */
  private static async runManualCommand(
    args: readonly string[],
  ): Promise<boolean> {
    if (args[0] === 'artifact') {
      const artifact = await import('#src/cli/artifact-command.js');
      await artifact.ArtifactCommand.main(args);
      return true;
    }
    if (args[0] === '--help' || args[0] === '-h' || args[0] === 'help') {
      const help = await import('#src/cli/help-command.js');
      help.HelpCommand.main();
      return true;
    }
    return false;
  }

  /**
   * A plain `AskUserQuestion` that the routing rule sends to Dash holds the hook until Dash
   * answers, so the 5-second deadline is lifted for it alone. Any other invocation keeps the deadline.
   */
  private static async routeAsk(props: {
    config: HooksConfig;
    invocation: {
      command: string | undefined;
      harness: HookHarness;
      stdin: string;
    };
    deadline: NodeJS.Timeout;
  }): Promise<void> {
    const router = new MailboxDashAskRouter({ config: props.config });

    if (!(await router.routes(props.invocation))) {
      return;
    }
    clearTimeout(props.deadline);

    const interrupt = new AskInterrupt().start();
    let output;
    try {
      output = await router.ask({
        ...props.invocation,
        now: new Date(),
        onQuestionWritten: () => DashHooksCommand.startRelay(props.config),
        interrupt: interrupt.signal,
      });
    } finally {
      interrupt.stop();
    }
    if (output !== undefined) {
      process.stdout.write(`${JSON.stringify(output)}\n`);
    }
  }

  private static async startRelay(config: HooksConfig): Promise<void> {
    RelayLauncher.startIfNeeded({
      config,
      relayConfig: await RelayConfig.load(),
      executable: process.execPath,
      args: [...process.execArgv, process.argv[1] ?? ''],
    });
  }

  /** Starts the relay and tee when this hook gave them something to send, and keeps the relay's reader lease fresh whatever the hook did. */
  private static async serveRelay(props: {
    config: HooksConfig;
    wroteHeartbeat: boolean;
  }): Promise<void> {
    const { config, wroteHeartbeat } = props;

    if (
      wroteHeartbeat ||
      (await MailboxOutbox.hasWaiting(config.mailboxRoot))
    ) {
      await DashHooksCommand.startRelay(config);
    }
    await DashHooksCommand.renewReaderLease(config);
    if (wroteHeartbeat) {
      await DashHooksCommand.startTee(config);
    }
  }

  /**
   * Keeps the relay's reader lease fresh with every hook event while the relay is configured and
   * not halted or deferred to the bench daemon, so a relay that exited idle, and starts again with the next hook, still counts as a reader.
   */
  private static async renewReaderLease(config: HooksConfig): Promise<void> {
    try {
      const relayConfig = await RelayConfig.load();

      if (
        relayConfig === undefined ||
        RelayLauncher.readiness({ config, relayConfig }) !== 'ready'
      ) {
        return;
      }
      await BestEffortReaderLeaseRefresh.forRelay({
        config,
        relayConfig,
        log: new FileHookLog({ logPath: config.logPath }),
      }).renew(BestEffortReaderLeaseRefresh.IDLE_TTL_MS);
    } catch (cause) {
      DashHooksCommand.logFailure('reader-lease', cause);
    }
  }

  private static async startTee(config: HooksConfig): Promise<void> {
    MetricsTeeLauncher.startIfNeeded({
      config,
      teeConfig: await TeeConfig.load(),
      executable: process.execPath,
      args: [...process.execArgv, process.argv[1] ?? ''],
    });
  }

  /** Logs a failure the hook couldn't log itself, such as reading stdin or starting the relay. Dropped if even the log path can't be worked out. */
  private static logFailure(event: string | undefined, cause: unknown): void {
    try {
      new FileHookLog({
        logPath: HooksConfig.fromEnvironment().logPath,
      }).failure({ event: event ?? '', cause, now: new Date() });
    } catch {
      return;
    }
  }
}
