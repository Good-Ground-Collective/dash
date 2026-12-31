import {
  addService,
  askHuman,
  getAnswer,
  publishArtifact,
  recall,
  remember,
  reportIssue,
} from '@good-ground-collective/agentic-communication-standards';

const pluginToolPrefix = 'mcp__plugin_dash-heartbeats_dash__';

/** How Claude Code names the Dash tools the dash-heartbeats plugin's tool server offers. */
export class DashToolNames {
  /** The server a hook payload names for a tool of the plugin: the plugin's own `dash` server, not one a person configured. */
  static readonly PLUGIN_SERVER = {
    name: 'plugin:dash-heartbeats:dash',
    source: 'plugin',
  } as const;

  /** `ask_human` as Claude Code names it in a hook payload and in a hook matcher. */
  static readonly ASK_HUMAN = `${pluginToolPrefix}${askHuman.name}`;

  /** `get_answer` as Claude Code names it in a hook payload and in a hook matcher. */
  static readonly GET_ANSWER = `${pluginToolPrefix}${getAnswer.name}`;

  /** Every Dash tool as Claude Code names it in a hook payload and in a hook matcher, the plugin's prefix followed by the tool's own name. */
  static readonly ALL: readonly string[] = [
    DashToolNames.ASK_HUMAN,
    DashToolNames.GET_ANSWER,
    `${pluginToolPrefix}${publishArtifact.name}`,
    `${pluginToolPrefix}${remember.name}`,
    `${pluginToolPrefix}${recall.name}`,
    `${pluginToolPrefix}${addService.name}`,
    `${pluginToolPrefix}${reportIssue.name}`,
  ];
}
