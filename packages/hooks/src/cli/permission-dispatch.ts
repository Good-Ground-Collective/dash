import type { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { AskInterrupt } from '#src/services/dash-ask-router/ask-interrupt.js';
import { MailboxPermissionRouter } from '#src/services/permission-router/permission-router.js';
import { PermissionTerminalCloser } from '#src/services/permission-router/permission-terminal-closer.js';

/** The hook as the command received it. */
interface HookCall {
  command: string | undefined;
  harness: HookHarness;
  stdin: string;
}

/**
 * The steps of `dash-hooks` that send a Claude Code permission prompt to Dash and close it again.
 * Each fails closed: an error leaves the terminal prompt as it is.
 */
export class PermissionDispatch {
  /** Whether this `PermissionRequest` goes to Dash. A routed prompt writes no question heartbeat, since its ask opens the Needs you item and a heartbeat first would push the same prompt twice. */
  static async routes(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
    invocation: HookCall;
  }): Promise<boolean> {
    try {
      return await new MailboxPermissionRouter({
        config: props.config,
      }).routes({ ...props.invocation, relayConfig: props.relayConfig });
    } catch {
      return false;
    }
  }

  /**
   * Holds the hook until Dash decides, so the 5-second deadline is lifted for it, then prints the
   * decision. Nothing is printed when the terminal prompt should decide.
   */
  static async ask(props: {
    config: HooksConfig;
    invocation: HookCall;
    deadline: NodeJS.Timeout;
    startRelay: () => void;
  }): Promise<void> {
    clearTimeout(props.deadline);

    const interrupt = new AskInterrupt().start();
    let output;
    try {
      output = await new MailboxPermissionRouter({
        config: props.config,
      }).ask({
        stdin: props.invocation.stdin,
        now: new Date(),
        onQuestionWritten: async () => {
          props.startRelay();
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

  /** Closes the ask a tool call that ran settled, and starts the relay to send the closing answer. */
  static async closeWhenToolRan(props: {
    config: HooksConfig;
    invocation: HookCall;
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
