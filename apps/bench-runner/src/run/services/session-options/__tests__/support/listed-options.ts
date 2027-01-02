import type {
  ModelInfo,
  SDKControlInitializeResponse,
  SlashCommand,
} from '@anthropic-ai/claude-agent-sdk/core';

/** What Claude Code lists, with only the fields the runner reads. */
export class ListedOptions {
  model(props: Partial<ModelInfo> = {}): ModelInfo {
    return {
      value: 'sonnet',
      displayName: 'Sonnet',
      description: 'A model',
      ...props,
    };
  }

  command(name: string, props: Partial<SlashCommand> = {}): SlashCommand {
    return { name, description: name, argumentHint: '', ...props };
  }

  /** An initialization result listing the commands of these names and one model. */
  initialization(names: string[]): SDKControlInitializeResponse {
    const response = {
      models: [this.model()],
      commands: names.map((name) => this.command(name)),
    };
    // SAFETY: a fixture carrying only the fields the runner reads
    return response as SDKControlInitializeResponse;
  }
}
