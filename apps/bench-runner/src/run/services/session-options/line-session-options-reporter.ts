import type {
  ModelInfo,
  SDKMessage,
  SlashCommand,
} from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';
import type { SdkMessageTranslator } from '#src/run/services/sdk-message-translator/sdk-message-translator.ts';
import type { SessionOptionsLineBuilder } from '#src/run/services/session-options/session-options-line-builder.ts';
import type { SessionOptionsReporter } from '#src/run/services/session-options/session-options-reporter.ts';

const lineSessionOptionsReporterPropsSchema = z.object({
  writer: z.custom<LineWriter>().describe('Where protocol lines go.'),
  translator: z
    .custom<
      Pick<SdkMessageTranslator, 'commandsChanged' | 'terminalCommands'>
    >()
    .describe('Reads what an SDK message says about the commands.'),
  builder: z
    .custom<SessionOptionsLineBuilder>()
    .describe('Builds the line from the lists.'),
});

/** How the SDK rejects a request that was still open when its session ended. */
const sessionEndedSchema = z.object({
  transportError: z.literal('query_closed'),
});

export class LineSessionOptionsReporter implements SessionOptionsReporter {
  private readonly props: z.output<
    typeof lineSessionOptionsReporterPropsSchema
  >;
  private models: ModelInfo[] | null = null;
  private commands: SlashCommand[] | null = null;
  private terminalCommands: string[] | null = null;
  private signal: AbortSignal | null = null;
  private closed = false;
  private printed = '';

  constructor(props: z.input<typeof lineSessionOptionsReporterPropsSchema>) {
    this.props = lineSessionOptionsReporterPropsSchema.parse(props);
  }

  collect(session: AgentQueryHandle, signal: AbortSignal): void {
    this.signal = signal;
    void this.readLists(session);
  }

  observe(message: SDKMessage): void {
    const { translator } = this.props;
    const changed = translator.commandsChanged(message);
    const terminal = translator.terminalCommands(message);
    if (changed === null && terminal === null) {
      return;
    }

    this.commands = changed ?? this.commands;
    this.terminalCommands = terminal ?? this.terminalCommands;
    this.print();
  }

  close(): void {
    this.closed = true;
  }

  /** A change of commands that came first is newer than the list this answers with, so it is kept. */
  private async readLists(session: AgentQueryHandle): Promise<void> {
    try {
      const { models, commands } = await session.initializationResult();
      this.models = models;
      this.commands ??= commands;
      this.print();
    } catch (error) {
      if (!this.isOver() && !sessionEndedSchema.safeParse(error).success) {
        this.props.writer.diagnostic(
          `Could not list the models and commands: ${String(error)}`,
        );
      }
    }
  }

  private print(): void {
    const { models, commands, terminalCommands } = this;
    if (
      this.isOver() ||
      models === null ||
      commands === null ||
      terminalCommands === null
    ) {
      return;
    }

    const line = this.props.builder.build({
      models,
      commands,
      terminalCommands,
    });
    const text = JSON.stringify(line);
    if (text !== this.printed) {
      this.printed = text;
      this.props.writer.write(line);
    }
  }

  private isOver(): boolean {
    return this.closed || this.signal?.aborted === true;
  }
}
