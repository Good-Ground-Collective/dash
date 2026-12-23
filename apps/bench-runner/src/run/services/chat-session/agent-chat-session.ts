import type {
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';
import type {
  FailedWork,
  SessionEnd,
} from '#src/run/definitions/work-outcome/work-outcome.ts';
import type { ChatInputQueue } from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import type { ChatMessageTranslator } from '#src/run/services/chat-message-translator/chat-message-translator.ts';
import { ChatSpend } from '#src/run/services/chat-session/chat-spend.ts';
import { ChatTurnState } from '#src/run/services/chat-session/chat-turn-state.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import { IntervalTextDeltaCoalescer } from '#src/run/services/text-delta-coalescer/interval-text-delta-coalescer.ts';
import type { TextDeltaCoalescer } from '#src/run/services/text-delta-coalescer/text-delta-coalescer.ts';

const agentChatSessionPropsSchema = z.object({
  writer: z.custom<LineWriter>().describe('Where protocol lines go.'),
  translator: z
    .custom<ChatMessageTranslator>()
    .describe('Turns SDK messages into chat lines.'),
  queue: z
    .custom<ChatInputQueue>()
    .describe('The owner messages the SDK reads as its prompt.'),
  deltaIntervalMs: z
    .number()
    .int()
    .positive()
    .describe('The least time between two text.delta lines.'),
  idleTimeoutMs: z
    .number()
    .int()
    .positive()
    .describe('How long a session waits for a message after a turn ends.'),
  first: z
    .custom<Pick<MessageLine, 'text' | 'images'>>()
    .nullable()
    .describe('The message that opens the session, or null when it resumes.'),
});

export class AgentChatSession implements ChatSession {
  private readonly props: z.output<typeof agentChatSessionPropsSchema>;
  private readonly coalescer: TextDeltaCoalescer;
  private handle: AgentQueryHandle | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private idleFired = false;
  private readonly turn = new ChatTurnState();
  private readonly spend = new ChatSpend();

  constructor(props: z.input<typeof agentChatSessionPropsSchema>) {
    this.props = agentChatSessionPropsSchema.parse(props);
    this.coalescer = new IntervalTextDeltaCoalescer({
      intervalMs: this.props.deltaIntervalMs,
      emit: (text) => {
        this.props.writer.write(this.props.translator.deltaLine(text));
      },
    });
    if (this.props.first !== null) {
      this.receive(this.props.first);
    }
  }

  async *prompt(): AsyncGenerator<SDKUserMessage> {
    for await (const message of this.props.queue.messages()) {
      this.turn.promptRead();
      yield message;
    }
  }

  receive(message: Pick<MessageLine, 'text' | 'images'>): boolean {
    if (!this.props.queue.push(message)) {
      return false;
    }
    this.stopIdleTimer();
    return true;
  }

  async interrupt(): Promise<void> {
    if (
      this.handle === null ||
      !(this.turn.turnMayBeRunning || this.props.queue.hasUnread())
    ) {
      this.props.writer.diagnostic('Ignored interrupt: no turn is running');
      return;
    }
    this.turn.interruptSent();
    try {
      await this.handle.interrupt();
    } catch (error) {
      this.turn.interruptFailed();
      this.props.writer.diagnostic(`Interrupt failed: ${String(error)}`);
    }
  }

  async drive(props: {
    query: AgentQueryHandle;
    observe: (message: SDKMessage) => FailedWork | null;
    abort: RunAbort;
  }): Promise<SessionEnd> {
    const { query, observe, abort } = props;
    this.handle = query;
    let sessionId: string | undefined;
    if (!this.turn.running && !this.props.queue.hasUnread()) {
      this.startIdleTimer();
    }

    try {
      for await (const message of query) {
        if (abort.reason !== null) {
          return { kind: 'aborted', reason: abort.reason };
        }
        const failure = observe(message);
        if (failure !== null) {
          this.props.queue.close();
          return failure;
        }
        sessionId = this.play(message) ?? sessionId;
      }
      return this.idleFired
        ? { kind: 'idle', sessionId, ...this.spend.fields }
        : { kind: 'finished', summary: null, artifact: null };
    } catch (error) {
      if (abort.reason !== null) {
        return { kind: 'aborted', reason: abort.reason };
      }
      if (this.idleFired && this.turn.lastTurnInterrupted) {
        this.props.writer.diagnostic(
          `Session closed after an interrupt: ${String(error)}`,
        );
        return { kind: 'idle', sessionId, ...this.spend.fields };
      }
      throw error;
    } finally {
      this.stopIdleTimer();
      this.coalescer.discard();
    }
  }

  private play(message: SDKMessage): string | undefined {
    const { translator, writer } = this.props;

    if (this.isTurnActivity(message)) {
      this.turn.activity();
      this.stopIdleTimer();
    }

    const delta = translator.delta(message);
    if (delta !== null) {
      this.coalescer.add(delta);
      return undefined;
    }

    const blocks = translator.blocks(message);
    if (blocks.length > 0) {
      this.coalescer.discard();
      for (const line of blocks) {
        writer.write(line);
      }
      return undefined;
    }

    const turnEnd = translator.turnEnd(message, this.turn.interruptRequested);
    if (turnEnd === null) {
      return undefined;
    }
    this.coalescer.discard();
    writer.write(turnEnd);
    this.spend.record(turnEnd);
    this.turn.turnEnded({ interrupted: turnEnd.outcome === 'interrupted' });
    if (!this.props.queue.hasUnread()) {
      this.startIdleTimer();
    }
    return turnEnd.sessionId;
  }

  /**
   * The SDK reads its prompt eagerly, so a follow-up is read during the turn before it. Main-session
   * output after a result therefore also says a turn is running. An init counts only after a prompt
   * was read, because a resumed session may emit it before any read.
   */
  private isTurnActivity(message: SDKMessage): boolean {
    if (message.type === 'stream_event' || message.type === 'assistant') {
      return message.parent_tool_use_id === null;
    }
    return (
      message.type === 'system' &&
      message.subtype === 'init' &&
      this.turn.turnMayBeRunning
    );
  }

  private startIdleTimer(): void {
    this.stopIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.idleFired = true;
      this.props.queue.close();
    }, this.props.idleTimeoutMs);
  }

  private stopIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}
