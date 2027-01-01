import { z } from 'zod';

import { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import type { HookCall } from '#src/contracts/hook-call.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';
import {
  FileToolServerRegistry,
  type ToolServerRegistry,
} from '#src/services/tool-server-registry/tool-server-registry.js';

const askRedirectPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  relayConfig: z.instanceof(RelayConfig).optional(),
  claude: z.instanceof(ClaudeProcessConfig).optional(),
  registry: z.custom<ToolServerRegistry>().optional(),
  log: z.custom<HookLog>().optional(),
});

export type AskRedirectProps = z.input<typeof askRedirectPropsSchema>;

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

/** What the hook prints to refuse a tool call and tell the agent why. */
export interface AskRedirectOutput {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'deny';
    permissionDecisionReason: string;
  };
}

/**
 * Turns a Claude Code `AskUserQuestion` away, pointing the agent to `ask_human`, in every session
 * where something can carry the question to Dash: the session's Dash tool server is running and
 * mail can be delivered. In every other case the call goes on to the hold for Dash's answer, for an
 * orchestrator, or to the terminal dialog. A check that fails for any reason is written to
 * `hooks.log` and counts as one of those cases, so a fault never blocks a question.
 */
export class AskRedirect {
  private readonly config: HooksConfig;
  private readonly relayConfig: RelayConfig | undefined;
  private readonly claude: ClaudeProcessConfig;
  private readonly registry: ToolServerRegistry;
  private readonly log: HookLog;

  constructor(props: AskRedirectProps) {
    const valid = askRedirectPropsSchema.parse(props);

    this.config = valid.config;
    this.relayConfig = valid.relayConfig;
    this.log = valid.log ?? new FileHookLog({ logPath: valid.config.logPath });
    this.claude = valid.claude ?? ClaudeProcessConfig.fromEnvironment();
    this.registry =
      valid.registry ?? new FileToolServerRegistry({ config: valid.config });
  }

  /** The refusal to print for this invocation, if it earns one, or `undefined` when the question should go on as it would without this. Never rejects. */
  async refusalFor(
    invocation: HookCall,
  ): Promise<AskRedirectOutput | undefined> {
    try {
      return await this.decide(invocation);
    } catch (cause) {
      this.log.failure({ event: 'ask-redirect', cause, now: new Date() });
      return undefined;
    }
  }

  private async decide(
    invocation: HookCall,
  ): Promise<AskRedirectOutput | undefined> {
    if (
      invocation.command !== 'pre-tool-use' ||
      invocation.harness !== 'claude-code'
    ) {
      return undefined;
    }

    const input = hookStdinSchema.safeParse(invocation.stdin.trim());
    if (!input.success || input.data.toolName !== 'AskUserQuestion') {
      return undefined;
    }
    if (!this.registry.isRunning(this.claude.claudePid)) {
      return undefined;
    }
    if (
      !RelayLauncher.canDeliver({
        config: this.config,
        relayConfig: this.relayConfig,
      })
    ) {
      return undefined;
    }

    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: AskRedirectReason.text(),
      },
    };
  }
}
