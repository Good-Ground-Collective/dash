import type { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import type { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import type { DashAskInvocation } from '#src/services/dash-ask-router/dash-ask-router.js';
import { AskInterrupt } from '#src/services/dash-ask-router/ask-interrupt.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import {
  MailboxPermissionRouter,
  type PermissionRouterProps,
} from '#src/services/permission-router/permission-router.js';
import { PermissionTerminalCloser } from '#src/services/permission-router/permission-terminal-closer.js';

/**
 * The steps of `dash-hooks` that send a Claude Code permission prompt to Dash and close it again.
 * Each fails closed: an error leaves the terminal prompt as it is.
 */
export class PermissionDispatch {
  /** Whether this `PermissionRequest` goes to Dash. An error in the check is written to `hooks.log`, and the prompt stays in the terminal. */
  static async routes(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
    invocation: DashAskInvocation;
    claude?: ClaudeProcessConfig | undefined;
  }): Promise<boolean> {
    try {
      return await new MailboxPermissionRouter({
        config: props.config,
        claude: props.claude,
      }).routes({ ...props.invocation, relayConfig: props.relayConfig });
    } catch (cause) {
      new FileHookLog({ logPath: props.config.logPath }).failure({
        event: 'permission-request',
        cause,
        now: new Date(),
      });
      return false;
    }
  }

  /**
   * Holds the hook until Dash decides, so the 5-second deadline is lifted for it, then prints the
   * decision. Nothing is printed when the terminal prompt should decide, and then, unless a
   * signal ended the hook or the tool ran, one question heartbeat says the session needs the person.
   */
  static async ask(props: {
    config: HooksConfig;
    invocation: DashAskInvocation;
    deadline: NodeJS.Timeout;
    startRelay: () => void;
    claude?: ClaudeProcessConfig | undefined;
    timing?:
      Partial<Omit<PermissionRouterProps, 'config' | 'claude'>> | undefined;
  }): Promise<void> {
    clearTimeout(props.deadline);

    const interrupt = new AskInterrupt().start();
    let output;
    try {
      output = await new MailboxPermissionRouter({
        ...props.timing,
        config: props.config,
        claude: props.claude,
      }).ask({
        stdin: props.invocation.stdin,
        now: new Date(),
        onQuestionWritten: async () => {
          props.startRelay();
        },
        interrupt: interrupt.signal,
        fallback: { startRelay: props.startRelay },
      });
    } finally {
      interrupt.stop();
    }
    if (output !== undefined) {
      process.stdout.write(`${JSON.stringify(output)}\n`);
    }
  }

  /** Closes the ask a tool call that ran settled, and starts the relay to send the closing answer. */
  static async closeWhenToolRan(props: {
    config: HooksConfig;
    invocation: DashAskInvocation;
    startRelay: () => void;
  }): Promise<void> {
    const closed = await new PermissionTerminalCloser({
      config: props.config,
    }).close(props.invocation);

    if (closed) {
      props.startRelay();
    }
  }
}
