import type { Options } from '@anthropic-ai/claude-agent-sdk/core';
import type { z } from 'zod';

import type { StartAgent } from '#src/protocol/contracts/start-agent.schema.ts';
import type { StartRestriction } from '#src/protocol/contracts/restriction/start-restriction.schema.ts';
import type { DashToolApproval } from '#src/run/services/dash-tool-approval/dash-tool-approval.ts';
import { PassedServerDashToolApproval } from '#src/run/services/dash-tool-approval/passed-server-dash-tool-approval.ts';
import type { AgentRunOptions } from '#src/run/services/task-run/agent-run-options/agent-run-options.ts';
import type { RunContext } from '#src/run/services/task-run/agent-run-options/run-context.ts';
import { sdkAgentRunOptionsPropsSchema } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options-props.ts';

/** Without its heartbeats Dash cannot follow a run, so no run turns this plugin off. */
const heartbeatsPlugin = 'dash-heartbeats@dash';

/**
 * The SDK options of a run. The task's folder is a fresh worktree of a repository the bench owner
 * cloned, holding only committed files and so no `settings.local.json`, or an empty scratch folder,
 * so the project settings loaded here are the ones the owner gets running `claude` in that
 * repository. `permissionMode` stays `default` because the other modes skip `canUseTool`, which
 * would keep the prompts from the person who started the task. A run for an agent overrides which
 * plugins the settings enable. People other than the bench's pairer can queue tasks too, and their
 * runs are restricted: the pairer's plugins and MCP servers carry the pairer's own connector
 * credentials, so such a run turns every plugin but heartbeats off and loads only the MCP servers
 * the start line names. `env` stays unset, so Claude Code inherits the environment the daemon built.
 */
export class SdkAgentRunOptions implements AgentRunOptions {
  private readonly props: z.output<typeof sdkAgentRunOptionsPropsSchema>;
  private readonly dashTools: DashToolApproval =
    new PassedServerDashToolApproval();

  constructor(props: z.input<typeof sdkAgentRunOptionsPropsSchema>) {
    this.props = sdkAgentRunOptionsPropsSchema.parse(props);
  }

  research(context: RunContext): Options {
    return this.options(context, this.props.taskPrompt.instructions());
  }

  chat(context: RunContext): Options {
    const options = this.options(
      context,
      this.props.taskPrompt.chatInstructions(),
    );
    options.includePartialMessages = true;
    const afterStep = [{ hooks: [this.props.stepMessages.afterStep] }];
    options.hooks = {
      ...options.hooks,
      PostToolUse: afterStep,
      PostToolUseFailure: afterStep,
    };
    if (context.start.resumeSessionId !== undefined) {
      options.resume = context.start.resumeSessionId;
    }
    return options;
  }

  private options(context: RunContext, instructions: string): Options {
    const { start, abort, facts } = context;
    const options: Options = {
      abortController: abort.controller,
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: [start.agent?.persona, instructions]
          .filter(Boolean)
          .join('\n\n'),
      },
      pathToClaudeCodeExecutable: start.claudePath,
      cwd: start.cwd,
      canUseTool: (toolName, input, details) =>
        this.props.permissions.decide({
          start,
          sessionId: facts.sessionId,
          toolName,
          input,
          toolUseId: details.toolUseID,
          signal: AbortSignal.any([details.signal, abort.controller.signal]),
        }),
    };
    if (start.model !== undefined) {
      options.model = start.model;
    }
    if (start.agent !== undefined) {
      options.settings = { enabledPlugins: this.enabledPlugins(start.agent) };
    }
    if (start.restriction !== undefined) {
      this.restrict(options, start.restriction);
    }
    return options;
  }

  private restrict(options: Options, restriction: StartRestriction): void {
    options.settings = {
      enabledPlugins: Object.fromEntries(
        this.turnedOff(restriction.disablePlugins),
      ),
      disableClaudeAiConnectors: true,
    };
    options.strictMcpConfig = true;
    options.mcpServers = restriction.onlyMcpServers;
    options.hooks = {
      PreToolUse: [{ hooks: [this.dashTools.preToolUse] }],
    };
  }

  private turnedOff(ids: string[]): [string, boolean][] {
    return ids.filter((id) => id !== heartbeatsPlugin).map((id) => [id, false]);
  }

  private enabledPlugins(agent: StartAgent): Record<string, boolean> {
    return Object.fromEntries([
      ...this.turnedOff(agent.disablePlugins),
      ...agent.enablePlugins.map((id) => [id, true]),
    ]);
  }
}
