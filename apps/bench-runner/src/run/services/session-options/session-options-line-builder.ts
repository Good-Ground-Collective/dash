import type {
  ModelInfo,
  SlashCommand,
} from '@anthropic-ai/claude-agent-sdk/core';

import type { SessionOptionsLine } from '#src/protocol/contracts/session-options/session-options-line.schema.ts';

export interface SessionOptionsLineBuilder {
  /**
   * The `session.options` line for what Claude Code listed, without the commands named in
   * `terminalCommands`, cut to the runner's limits.
   */
  build(lists: {
    models: ModelInfo[];
    commands: SlashCommand[];
    terminalCommands: string[];
  }): SessionOptionsLine;
}
