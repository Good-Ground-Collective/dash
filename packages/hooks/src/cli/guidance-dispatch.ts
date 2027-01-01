import type { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import { ClaudeSettingsConfig } from '#src/config/claude-settings-config.js';
import type { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import type { HookCall } from '#src/contracts/hook-call.js';
import { AskRedirect } from '#src/services/ask-redirect/ask-redirect.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MissionStartNote } from '#src/services/mission-start-note/mission-start-note.js';
import { SessionStartNote } from '#src/services/session-start-note/session-start-note.js';

/**
 * The steps of `dash-hooks` that tell a Claude Code agent about Dash: turning its `AskUserQuestion`
 * away, the note a session starts with, and the mission's notes after a mission starts
 * mid-session. Each fails open: an error is written to `hooks.log`, nothing is printed, and the
 * hook carries on as it would without them.
 */
export class GuidanceDispatch {
  /** Prints the refusal and returns true when this `AskUserQuestion` is sent to Dash; prints nothing and returns false otherwise. */
  static async redirect(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
    invocation: HookCall;
    claude: ClaudeProcessConfig;
  }): Promise<boolean> {
    try {
      const output = await new AskRedirect({
        config: props.config,
        relayConfig: props.relayConfig,
        claude: props.claude,
      }).refusalFor(props.invocation);

      if (output === undefined) {
        return false;
      }

      process.stdout.write(`${JSON.stringify(output)}\n`);
      return true;
    } catch (cause) {
      GuidanceDispatch.logFailure('ask-redirect', props.config, cause);
      return false;
    }
  }

  /**
   * Prints the note for a Claude Code `SessionStart`, and nothing for any other event or
   * harness.
   */
  static async announceSessionStart(props: {
    config: HooksConfig;
    invocation: HookCall;
  }): Promise<void> {
    try {
      const output = await new SessionStartNote({
        config: props.config,
        settings: ClaudeSettingsConfig.fromEnvironment(),
      }).output(props.invocation);

      if (output !== undefined) {
        process.stdout.write(`${JSON.stringify(output)}\n`);
      }
    } catch (cause) {
      GuidanceDispatch.logFailure('session-start-note', props.config, cause);
    }
  }

  /**
   * Prints the mission's notes after a `flight-rules mission start` in a Claude Code session, and
   * nothing after any other command.
   */
  static async announceMissionStart(props: {
    config: HooksConfig;
    invocation: HookCall;
  }): Promise<void> {
    try {
      const output = await new MissionStartNote({
        config: props.config,
      }).output(props.invocation);

      if (output !== undefined) {
        process.stdout.write(`${JSON.stringify(output)}\n`);
      }
    } catch (cause) {
      GuidanceDispatch.logFailure('mission-memory', props.config, cause);
    }
  }

  private static logFailure(
    event: string,
    config: HooksConfig,
    cause: unknown,
  ): void {
    new FileHookLog({ logPath: config.logPath }).failure({
      event,
      cause,
      now: new Date(),
    });
  }
}
