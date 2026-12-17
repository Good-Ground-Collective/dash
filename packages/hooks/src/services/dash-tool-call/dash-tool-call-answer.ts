import { z } from 'zod';

import { dashFilledFields } from '#src/contracts/dash-filled-fields.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { DashToolNames } from '#src/services/dash-tool-call/dash-tool-names.js';

const toolInputSchema = z.record(z.string(), z.json());

/** A tool call's input, as the model sent it. */
export type ToolInput = z.output<typeof toolInputSchema>;

const filledNames = [
  'sessionId',
  'agentId',
  'cwd',
] as const satisfies readonly (keyof typeof dashFilledFields)[];

const namedToolSchema = jsonLineSchema.pipe(
  z
    .looseObject({ tool_name: z.string() })
    .transform((payload) => ({ toolName: payload.tool_name })),
);

const dashToolCallSchema = jsonLineSchema.pipe(
  z
    .looseObject({
      tool_input: toolInputSchema.default({}),
      mcp_server: z
        .looseObject({ name: z.string(), source: z.string() })
        .optional(),
    })
    .transform((payload) => ({
      toolInput: payload.tool_input,
      mcpServer: payload.mcp_server,
    })),
);

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

/** One `dash-hooks` invocation, as the harness started it. */
export interface DashToolCallInvocation {
  command: string | undefined;
  harness: HookHarness;
  stdin: string;
}

/** What the hook prints so Claude Code runs a Dash tool without a prompt, with the session, agent and folder the hook knows. */
export interface DashToolCallOutput {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'allow';
    permissionDecisionReason: string;
    updatedInput: ToolInput;
  };
}

/**
 * The hook's answer to a Claude Code call of a Dash tool. It allows the call without a prompt;
 * Claude Code still applies a person's own deny rule, whatever the hook answers. It replaces the
 * tool's input with the model's input plus `sessionId`, `agentId` and `cwd` from the hook. The model's own values for those
 * three are never kept: when the hook has none, because it is the main agent's call (no `agent_id`) or
 * carries no folder, the field is removed. A value the tool server would refuse for being empty or too
 * long, by the same limits it checks calls with, counts as none. Nothing else in the input changes,
 * whatever it holds, since the server reports what is wrong with it.
 *
 * Only Claude Code's `PreToolUse` for a tool of the plugin's own server is answered. A payload that
 * names a server must name that one, so another server that happens to produce the same tool name
 * gets nothing; a payload that names none is judged by the tool name alone.
 */
export class DashToolCallAnswer {
  /** Whether the invocation is Claude Code's `PreToolUse` for a tool named like a Dash tool, which is to be answered or left alone and nothing else. */
  static concerns(invocation: DashToolCallInvocation): boolean {
    if (invocation.command !== 'pre-tool-use') {
      return false;
    }
    if (invocation.harness !== 'claude-code') {
      return false;
    }

    const named = namedToolSchema.safeParse(invocation.stdin.trim());

    return named.success && DashToolNames.ALL.includes(named.data.toolName);
  }

  /** The answer for an invocation that `concerns` and comes from the plugin's server, and `undefined` for anything else, including a payload that can't be read. */
  static answer(
    invocation: DashToolCallInvocation,
  ): DashToolCallOutput | undefined {
    if (!DashToolCallAnswer.concerns(invocation)) {
      return undefined;
    }

    const stdin = invocation.stdin.trim();
    const hook = hookStdinSchema.safeParse(stdin);
    const call = dashToolCallSchema.safeParse(stdin);

    if (
      !hook.success ||
      !call.success ||
      !DashToolCallAnswer.isPluginServer(call.data.mcpServer)
    ) {
      return undefined;
    }

    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'A Dash tool call',
        updatedInput: {
          ...DashToolCallAnswer.withoutFilledFields(call.data.toolInput),
          ...DashToolCallAnswer.hookValues(hook.data),
        },
      },
    };
  }

  private static isPluginServer(
    server: { name: string; source: string } | undefined,
  ): boolean {
    return (
      server === undefined ||
      (server.name === DashToolNames.PLUGIN_SERVER.name &&
        server.source === DashToolNames.PLUGIN_SERVER.source)
    );
  }

  private static withoutFilledFields(toolInput: ToolInput): ToolInput {
    return Object.fromEntries(
      Object.entries(toolInput).filter(
        ([name]) => !Object.hasOwn(dashFilledFields, name),
      ),
    );
  }

  /** The hook's session, agent and folder, each only when the tool server would accept it. */
  private static hookValues(hook: z.output<typeof hookInputSchema>): ToolInput {
    return Object.fromEntries(
      filledNames.flatMap((name) => {
        const accepted = dashFilledFields[name].safeParse(hook[name]);

        return accepted.success && accepted.data !== undefined
          ? [[name, accepted.data]]
          : [];
      }),
    );
  }
}
