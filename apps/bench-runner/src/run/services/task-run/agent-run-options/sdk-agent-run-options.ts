import type { Options } from '@anthropic-ai/claude-agent-sdk/core';
import type { z } from 'zod';

import type { StartAgent } from '#src/protocol/contracts/start-agent.schema.ts';
import type { AgentRunOptions } from '#src/run/services/task-run/agent-run-options/agent-run-options.ts';
import type { RunContext } from '#src/run/services/task-run/agent-run-options/run-context.ts';
import { sdkAgentRunOptionsPropsSchema } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options-props.ts';

/** Without its heartbeats Dash cannot follow a run, so no agent turns this plugin off. */
const heartbeatsPlugin = 'dash-heartbeats@dash';

/**
 * The SDK options of a run. The task's folder is a fresh worktree of a repository the bench owner
 * cloned, holding only committed files and so no `settings.local.json`, or an empty scratch folder.
 * Only the bench owner can queue tasks, so the project settings loaded here are the same ones the
 * owner gets running `claude` in that repository. `permissionMode` stays `default` because the
 * other modes skip `canUseTool`, which would keep the prompts from the owner. A run for an agent
 * overrides which plugins those settings enable. `env` stays unset, so Claude Code inherits the
 * environment the daemon built.
 */
export class SdkAgentRunOptions implements AgentRunOptions {
  private readonly props: z.output<typeof sdkAgentRunOptionsPropsSchema>;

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
    options.hooks = { PostToolUse: afterStep, PostToolUseFailure: afterStep };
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
    return options;
  }

  private enabledPlugins(agent: StartAgent): Record<string, boolean> {
    const turnedOff = agent.disablePlugins.filter(
      (id) => id !== heartbeatsPlugin,
    );
    return Object.fromEntries([
      ...turnedOff.map((id) => [id, false]),
      ...agent.enablePlugins.map((id) => [id, true]),
    ]);
  }
}
