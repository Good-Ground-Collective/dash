import type { Options } from '@anthropic-ai/claude-agent-sdk/core';
import type { z } from 'zod';

import type { StartBoxed } from '#src/protocol/contracts/boxed/start-boxed.schema.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { StartAgent } from '#src/protocol/contracts/start-agent.schema.ts';
import type { StartRestriction } from '#src/protocol/contracts/restriction/start-restriction.schema.ts';
import type { DashToolApproval } from '#src/run/services/dash-tool-approval/dash-tool-approval.ts';
import { PassedServerDashToolApproval } from '#src/run/services/dash-tool-approval/passed-server-dash-tool-approval.ts';
import type { ImagePluginIds } from '#src/run/services/image-plugin-ids/image-plugin-ids.ts';
import { InlineImagePluginIds } from '#src/run/services/image-plugin-ids/inline-image-plugin-ids.ts';
import type { AgentRunOptions } from '#src/run/services/task-run/agent-run-options/agent-run-options.ts';
import type { RunContext } from '#src/run/services/task-run/agent-run-options/run-context.ts';
import { sdkAgentRunOptionsPropsSchema } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options-props.ts';

/** Without its heartbeats Dash cannot follow a run, so no run turns this plugin off. */
const heartbeatsPlugin = 'dash-heartbeats@dash';

/**
 * The SDK options of a run. The task's folder is a fresh worktree of a repository the bench owner
 * cloned, holding only committed files and so no `settings.local.json`, or an empty scratch folder,
 * so the project settings loaded here are the ones the owner gets running `claude` in that
 * repository. On the bench machine `permissionMode` stays `default`, so that the person who started
 * the task gets its prompts. A boxed run has its container as the boundary: it bypasses permissions,
 * with `canUseTool` still getting the few calls Claude Code asks about anyway, and loads the image's
 * plugins by path, to which an agent's plugin rules apply by name. A restriction turns off an
 * image's plugin only when it names that copy. A run for an agent overrides which
 * plugins the settings enable. People other than the bench's pairer can queue tasks too, and their
 * runs are restricted: the pairer's plugins and MCP servers carry the pairer's own connector
 * credentials, so such a run turns every plugin but heartbeats off and loads only the MCP servers
 * the start line names. `env` stays unset, so Claude Code inherits the environment the daemon built.
 */
export class SdkAgentRunOptions implements AgentRunOptions {
  private readonly props: z.output<typeof sdkAgentRunOptionsPropsSchema>;
  private readonly dashTools: DashToolApproval =
    new PassedServerDashToolApproval();
  private readonly imagePlugins: ImagePluginIds = new InlineImagePluginIds();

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
        append: [
          start.agent?.persona,
          instructions,
          start.boxed && this.props.taskPrompt.boxInstructions(),
        ]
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
    if (start.effort !== undefined) {
      options.effort = start.effort;
    }
    const settings = this.settings(start);
    if (settings !== undefined) {
      options.settings = settings;
    }
    if (start.restriction !== undefined) {
      this.restrict(options, start.restriction);
    }
    if (start.boxed !== undefined) {
      this.box(options, start.boxed);
    }
    return options;
  }

  private settings(start: StartLine) {
    const { agent, restriction, boxed } = start;
    if (!agent && !restriction && !boxed) {
      return undefined;
    }

    const switches = restriction
      ? this.turnedOff(restriction.disablePlugins)
      : this.withImageCopies(this.agentSwitches(agent), boxed);
    const enabledPlugins = Object.fromEntries(
      boxed
        ? [...switches, [this.imagePlugins.heartbeats, true] as const]
        : switches,
    );
    return restriction
      ? { enabledPlugins, disableClaudeAiConnectors: true }
      : { enabledPlugins };
  }

  private restrict(options: Options, restriction: StartRestriction): void {
    options.strictMcpConfig = true;
    options.mcpServers = restriction.onlyMcpServers;
    options.hooks = {
      PreToolUse: [{ hooks: [this.dashTools.preToolUse] }],
    };
  }

  private box(options: Options, boxed: StartBoxed): void {
    options.permissionMode = 'bypassPermissions';
    options.allowDangerouslySkipPermissions = true;
    options.plugins = boxed.pluginPaths.map((path) => ({
      type: 'local',
      path,
    }));
  }

  private turnedOff(ids: string[]): [string, boolean][] {
    return ids.filter((id) => id !== heartbeatsPlugin).map((id) => [id, false]);
  }

  private agentSwitches(agent: StartAgent | undefined): [string, boolean][] {
    if (agent === undefined) {
      return [];
    }
    return [
      ...this.turnedOff(agent.disablePlugins),
      ...agent.enablePlugins.map((id): [string, boolean] => [id, true]),
    ];
  }

  /** In a box, the same switches for the image's plugins, so an agent's rules match by name. */
  private withImageCopies(
    switches: [string, boolean][],
    boxed: StartBoxed | undefined,
  ): [string, boolean][] {
    if (boxed === undefined) {
      return switches;
    }
    return switches.flatMap(([id, enabled]): [string, boolean][] => [
      [id, enabled],
      [this.imagePlugins.twinOf(id), enabled],
    ]);
  }
}
