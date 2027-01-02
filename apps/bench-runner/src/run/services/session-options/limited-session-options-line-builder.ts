import type {
  ModelInfo,
  SlashCommand,
} from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { SessionOptionsLine } from '#src/protocol/contracts/session-options/session-options-line.schema.ts';
import { effortLevels } from '#src/protocol/contracts/settings/effort-level.schema.ts';
import type { SessionOptionsLineBuilder } from '#src/run/services/session-options/session-options-line-builder.ts';
import type { TextTruncator } from '#src/run/services/text-truncator/text-truncator.ts';
import { Utf8TextTruncator } from '#src/run/services/text-truncator/utf8-text-truncator.ts';

const limitSchema = z.number().int().positive();

const limitedSessionOptionsLineBuilderPropsSchema = z.object({
  modelLimit: limitSchema.describe('The most models a line lists.'),
  commandLimit: limitSchema.describe('The most commands a line lists.'),
  aliasLimit: limitSchema.describe('The most aliases a command lists.'),
  nameLimitBytes: limitSchema.describe(
    'The longest command name, alias, model id or model name.',
  ),
  descriptionLimitBytes: limitSchema.describe(
    'Where a description is cut short.',
  ),
  argumentHintLimitBytes: limitSchema.describe(
    'Where an argument hint is cut short.',
  ),
  lineLimitBytes: limitSchema.describe(
    'The longest line, serialized and with its newline.',
  ),
  truncator: z
    .custom<TextTruncator>()
    .default(() => new Utf8TextTruncator())
    .describe('Cuts free text short.'),
});

type Model = SessionOptionsLine['models'][number];
type Command = SessionOptionsLine['commands'][number];

/**
 * An id or a command name is never cut short, since a cut one would select or run nothing: an
 * entry whose own is empty or over the limit is left out.
 */
export class LimitedSessionOptionsLineBuilder implements SessionOptionsLineBuilder {
  private readonly props: z.output<
    typeof limitedSessionOptionsLineBuilderPropsSchema
  >;

  constructor(
    props: z.input<typeof limitedSessionOptionsLineBuilderPropsSchema>,
  ) {
    this.props = limitedSessionOptionsLineBuilderPropsSchema.parse(props);
  }

  build(lists: {
    models: ModelInfo[];
    commands: SlashCommand[];
    terminalCommands: string[];
  }): SessionOptionsLine {
    const line: SessionOptionsLine = {
      type: 'session.options',
      models: this.models(lists.models),
      commands: [],
    };

    line.commands = this.fitting(
      this.commands(lists.commands, new Set(lists.terminalCommands)),
      this.props.lineLimitBytes - this.bytes(line) - 1,
    );
    return line;
  }

  private models(models: ModelInfo[]): Model[] {
    return models
      .filter((model) => this.isUsableName(model.value))
      .slice(0, this.props.modelLimit)
      .map((model) => this.model(model));
  }

  private model(model: ModelInfo): Model {
    const { nameLimitBytes, truncator } = this.props;
    const { resolvedModel } = model;
    const supported: string[] = model.supportedEffortLevels ?? [];
    const listed: Model = {
      id: model.value,
      name: truncator.truncate(model.displayName, nameLimitBytes),
      effortLevels: effortLevels.filter((level) => supported.includes(level)),
    };
    if (resolvedModel !== undefined && this.isUsableName(resolvedModel)) {
      listed.resolvedModel = resolvedModel;
    }
    return listed;
  }

  /** The commands to list, each name once, the first one listed under it kept. */
  private commands(
    commands: SlashCommand[],
    terminalCommands: Set<string>,
  ): Command[] {
    const byName = new Map<string, SlashCommand>();
    for (const command of commands) {
      const { name } = command;
      if (
        this.isUsableName(name) &&
        !terminalCommands.has(name) &&
        !byName.has(name)
      ) {
        byName.set(name, command);
      }
    }

    return [...byName.values()]
      .slice(0, this.props.commandLimit)
      .map((command) => this.command(command));
  }

  private command(command: SlashCommand): Command {
    const { truncator, aliasLimit } = this.props;
    return {
      name: command.name,
      description: truncator.truncate(
        command.description,
        this.props.descriptionLimitBytes,
      ),
      argumentHint: truncator.truncate(
        command.argumentHint,
        this.props.argumentHintLimitBytes,
      ),
      aliases: (command.aliases ?? [])
        .filter((alias) => this.isUsableName(alias))
        .slice(0, aliasLimit),
    };
  }

  /** The commands from the start of the list that fit `room` bytes inside the line's array. */
  private fitting(commands: Command[], room: number): Command[] {
    let used = 0;
    let count = 0;
    for (const command of commands) {
      used += this.bytes(command) + (count === 0 ? 0 : 1);
      if (used > room) {
        break;
      }
      count += 1;
    }
    return commands.slice(0, count);
  }

  private isUsableName(name: string): boolean {
    return (
      name !== '' &&
      Buffer.byteLength(name, 'utf8') <= this.props.nameLimitBytes
    );
  }

  private bytes(value: SessionOptionsLine | Command): number {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
  }
}
