import { text } from 'node:stream/consumers';

import { GuidanceDispatch } from '#src/cli/guidance-dispatch.js';
import { PermissionDispatch } from '#src/cli/permission-dispatch.js';
import { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { TeeConfig } from '#src/config/tee-config.js';
import { HookArgumentParser } from '#src/contracts/hook-argument-parser.js';
import type { HookCall } from '#src/contracts/hook-call.js';
import { AskInterrupt } from '#src/services/dash-ask-router/ask-interrupt.js';
import { MailboxDashAskRouter } from '#src/services/dash-ask-router/dash-ask-router.js';
import { DashToolCallAnswer } from '#src/services/dash-tool-call/dash-tool-call-answer.js';
import { FileHeartbeatHook } from '#src/services/heartbeat-hook/heartbeat-hook.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxOutbox } from '#src/services/mailbox-outbox/mailbox-outbox.js';
import { MailboxTerminalAnswers } from '#src/services/terminal-answers/terminal-answers.js';
import { MetricsTeeLauncher } from '#src/services/metrics-tee-launcher/metrics-tee-launcher.js';
import { HookReaderLease } from '#src/services/reader-lease/hook-reader-lease.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

/**
 * The `dash-hooks <event> [--harness claude-code|codex]` command a harness runs for each hook. It
 * always exits 0 and prints nothing, except when it answers a Claude Code call of a Dash tool (see
 * `DashToolCallAnswer`, which does nothing else for that call), turns a plain `AskUserQuestion`
 * away to `ask_human`, adds the Dash note to a Claude Code session's start (see
 * `GuidanceDispatch`), prints the mission's notes after a mid-session `flight-rules mission start`
 * (`dash-hooks mission-memory`, see `MissionStartNote`, which does nothing else), or answers a
 * plain `AskUserQuestion` or a Claude Code permission prompt for Dash (see `MailboxDashAskRouter`
 * and `MailboxPermissionRouter`), or sends what the owner chose in the terminal for an
 * `AskUserQuestion` it had withdrawn from Dash (see `MailboxTerminalAnswers`). After writing a
 * heartbeat, or finding an envelope waiting in a session mailbox, it starts the relay if none is
 * running, and the metrics tee too when `hooks.json` has a `tee` section. `dash-hooks relay` and
 * `dash-hooks tee` run those themselves.
 * `dash-hooks away [on|off]` shows or sets "I'm away". `dash-hooks await` is not a hook: it waits
 * for an answer for as long as it is asked to, so it runs before the deadline below is armed.
 * `dash-hooks artifact` hands a file to Dash as an `agent.artifact`, and `dash-hooks --help` lists
 * the commands. `dash-hooks mcp` is the tool server Claude Code starts; it loads its code only for
 * itself and likewise runs before the deadline.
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
    if (args[0] === 'mcp') {
      const mcp = await import('#src/cli/mcp-command.js');
      mcp.McpCommand.main();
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
      const invocation = { command, harness, stdin };

      if (command === 'mission-memory') {
        await GuidanceDispatch.announceMissionStart({
          config: HooksConfig.fromEnvironment(),
          invocation,
        });
      } else if (DashToolCallAnswer.concerns(invocation)) {
        DashHooksCommand.answerDashToolCall(invocation);
      } else {
        await DashHooksCommand.run({ event, invocation, deadline });
      }
    } catch (cause) {
      DashHooksCommand.logFailure(event, cause);
    }

    process.exitCode = 0;
  }

  /**
   * Prints the answer to a Dash tool call, if the call is one to answer, and does nothing else: no
   * configuration, heartbeat or relay is touched, so the answer is out well inside the deadline and
   * a Dash tool call can never be taken for an `AskUserQuestion` or become a `question` heartbeat.
   */
  private static answerDashToolCall(invocation: HookCall): void {
    const output = DashToolCallAnswer.answer(invocation);

    if (output !== undefined) {
      process.stdout.write(`${JSON.stringify(output)}\n`);
    }
  }

  /**
   * Writes the heartbeat, serves the relay, and carries out whichever Dash routing the invocation calls for.
   * An `AskUserQuestion` turned away to `ask_human` writes no heartbeat, since the call never runs to report
   * that it finished and the session would look stuck on a question, and is routed no further.
   */
  private static async run(props: {
    event: string | undefined;
    invocation: HookCall;
    deadline: NodeJS.Timeout;
  }): Promise<void> {
    const { event, invocation, deadline } = props;
    const config = HooksConfig.fromEnvironment();
    const relayConfig = await DashHooksCommand.loadRelayConfig();
    const claude = ClaudeProcessConfig.fromEnvironment();
    const redirected = await GuidanceDispatch.redirect({
      config,
      relayConfig,
      invocation,
      claude,
    });
    await GuidanceDispatch.announceSessionStart({ config, invocation });
    const heartbeat = redirected
      ? undefined
      : await new FileHeartbeatHook({ config }).handle({
          ...invocation,
          now: new Date(),
        });
    const startRelay = () => {
      DashHooksCommand.startRelay({ config, relayConfig });
    };

    await DashHooksCommand.reportTerminalAnswers({
      event,
      config,
      invocation,
      startRelay,
    });
    await DashHooksCommand.serveRelay({
      config,
      relayConfig,
      startsServices: redirected || heartbeat !== undefined,
    });
    if (redirected) {
      return;
    }
    await DashHooksCommand.routePermission({
      config,
      relayConfig,
      invocation,
      deadline,
      startRelay,
      claude,
    });
    await DashHooksCommand.routeAsk({
      config,
      relayConfig,
      invocation,
      deadline,
    });
  }

  /**
   * Tells Dash what the terminal settled: a permission prompt whose tool ran, and a question
   * answered there. A failure in either is logged and the hook carries on.
   */
  private static async reportTerminalAnswers(props: {
    event: string | undefined;
    config: HooksConfig;
    invocation: HookCall;
    startRelay: () => void;
  }): Promise<void> {
    const { event, ...settled } = props;

    await PermissionDispatch.closeWhenToolRan(settled).catch(
      (cause: unknown) => {
        DashHooksCommand.logFailure(event, cause);
      },
    );
    await DashHooksCommand.sendTerminalAnswer(settled).catch(
      (cause: unknown) => {
        DashHooksCommand.logFailure(event, cause);
      },
    );
  }

  /** Holds the hook for Dash on a permission prompt that goes there. */
  private static async routePermission(
    props: Parameters<typeof PermissionDispatch.ask>[0] & {
      relayConfig: RelayConfig | undefined;
    },
  ): Promise<void> {
    if (await PermissionDispatch.routes(props)) {
      await PermissionDispatch.ask(props);
    }
  }

  /** Sends what the owner chose in the terminal for a question Dash did not answer in time, and starts the relay to forward it. */
  private static async sendTerminalAnswer(props: {
    config: HooksConfig;
    invocation: HookCall;
    startRelay: () => void;
  }): Promise<void> {
    const sent = await new MailboxTerminalAnswers({
      config: props.config,
    }).send(props.invocation);

    if (sent) {
      props.startRelay();
    }
  }

  /** Runs `artifact` or `--help`, which a person or agent types rather than a harness; false for anything else. */
  private static async runManualCommand(
    args: readonly string[],
  ): Promise<boolean> {
    if (args[0] === 'artifact') {
      const artifact = await import('#src/cli/artifact/artifact-command.js');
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
    relayConfig: RelayConfig | undefined;
    invocation: HookCall;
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
        onQuestionWritten: async () => {
          DashHooksCommand.startRelay({
            config: props.config,
            relayConfig: props.relayConfig,
          });
        },
        interrupt: interrupt.signal,
      });
    } finally {
      interrupt.stop();
    }
    if (output !== undefined) {
      process.stdout.write(`${JSON.stringify(output)}\n`);
    }
  }

  private static startRelay(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
  }): void {
    RelayLauncher.startIfNeeded({
      config: props.config,
      relayConfig: props.relayConfig,
      executable: process.execPath,
      args: [...process.execArgv, process.argv[1] ?? ''],
    });
  }

  /**
   * Starts the relay and tee when this hook wrote a heartbeat or turned a question away to be asked
   * through the Dash tools, and keeps the relay's reader lease fresh whatever the hook did.
   */
  private static async serveRelay(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
    startsServices: boolean;
  }): Promise<void> {
    const { config, relayConfig, startsServices } = props;

    if (
      startsServices ||
      (await MailboxOutbox.hasWaiting(config.mailboxRoot))
    ) {
      DashHooksCommand.startRelay({ config, relayConfig });
    }
    try {
      await HookReaderLease.renew({ config, relayConfig });
    } catch (cause) {
      DashHooksCommand.logFailure('reader-lease', cause);
    }
    if (startsServices) {
      await DashHooksCommand.startTee(config);
    }
  }

  /** The relay's configuration, or `undefined` when it is missing or invalid, the invalid case logged, so no relay starts and no lease is kept. */
  private static async loadRelayConfig(): Promise<RelayConfig | undefined> {
    try {
      return await RelayConfig.load();
    } catch (cause) {
      DashHooksCommand.logFailure('relay-config', cause);
      return undefined;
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
