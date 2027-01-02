import type {
  Options,
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';
import type {
  FailedWork,
  SessionEnd,
} from '#src/run/definitions/work-outcome/work-outcome.ts';
import type { ChatInput } from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import type { SessionOptionsReporter } from '#src/run/services/session-options/session-options-reporter.ts';

const optionsReportingChatSessionPropsSchema = z.object({
  chat: z.custom<ChatSession>().describe('The chat that is played.'),
  sessionOptions: z
    .custom<SessionOptionsReporter>()
    .describe("Reports the session's models and commands."),
});

/** A chat that reports its session's models and commands for as long as it is driven. */
export class OptionsReportingChatSession implements ChatSession {
  private readonly props: z.output<
    typeof optionsReportingChatSessionPropsSchema
  >;

  constructor(props: z.input<typeof optionsReportingChatSessionPropsSchema>) {
    this.props = optionsReportingChatSessionPropsSchema.parse(props);
  }

  prompt(): AsyncIterable<SDKUserMessage> {
    return this.props.chat.prompt();
  }

  startOptions(options: Options): Options {
    return this.props.chat.startOptions(options);
  }

  receive(
    message: ChatInput & Pick<MessageLine, 'settings'>,
  ): Promise<boolean> {
    return this.props.chat.receive(message);
  }

  interrupt(): Promise<void> {
    return this.props.chat.interrupt();
  }

  afterEarlierInput(): Promise<void> {
    return this.props.chat.afterEarlierInput();
  }

  async drive(props: {
    query: AgentQueryHandle;
    observe: (message: SDKMessage) => FailedWork | null;
    abort: RunAbort;
  }): Promise<SessionEnd> {
    const { chat, sessionOptions } = this.props;
    sessionOptions.collect(props.query, props.abort.controller.signal);

    try {
      return await chat.drive({
        ...props,
        observe: (message) => {
          const failure = props.observe(message);
          if (failure === null) {
            sessionOptions.observe(message);
          }
          return failure;
        },
      });
    } finally {
      sessionOptions.close();
    }
  }
}
