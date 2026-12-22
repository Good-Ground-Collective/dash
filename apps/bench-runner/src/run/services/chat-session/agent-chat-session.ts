import { z } from 'zod';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';
import type { SessionEnd } from '#src/run/definitions/work-outcome/work-outcome.ts';
import type { ChatInputQueue } from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import type { ChatMessageTranslator } from '#src/run/services/chat-message-translator/chat-message-translator.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import { IntervalTextDeltaCoalescer } from '#src/run/services/text-delta-coalescer/interval-text-delta-coalescer.ts';
import type { TextDeltaCoalescer } from '#src/run/services/text-delta-coalescer/text-delta-coalescer.ts';
import type {
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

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
  private inTurn = false;
  private interruptRequested = false;
  /** A prompt message was read during the current turn, ahead of its result. */
  private followUpRead = false;
  /** A prompt message was read during the turn that just ended, so the next turn may already be running. */
  private readSinceResult = false;
  private lastTurnInterrupted = false;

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
      if (!this.inTurn) {
        this.interruptRequested = false;
        this.readSinceResult = false;
      }
      this.followUpRead = this.inTurn;
      this.inTurn = true;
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
      !(this.inTurn || this.readSinceResult || this.props.queue.hasUnread())
    ) {
      this.props.writer.diagnostic('Ignored interrupt: no turn is running');
      return;
    }
    this.interruptRequested = true;
    try {
      await this.handle.interrupt();
    } catch (error) {
      this.interruptRequested = false;
      this.props.writer.diagnostic(`Interrupt failed: ${String(error)}`);
    }
  }

  async drive(props: {
    query: AgentQueryHandle;
    observe: (message: SDKMessage) => void;
    abort: RunAbort;
  }): Promise<SessionEnd> {
    const { query, observe, abort } = props;
    this.handle = query;
    let sessionId: string | undefined;
    if (!this.inTurn && !this.props.queue.hasUnread()) {
      this.startIdleTimer();
    }

    try {
      for await (const message of query) {
        if (abort.reason !== null) {
          return { kind: 'aborted', reason: abort.reason };
        }
        observe(message);
        sessionId = this.play(message) ?? sessionId;
      }
      return this.idleFired
        ? { kind: 'idle', sessionId }
        : { kind: 'finished', summary: null, artifact: null };
    } catch (error) {
      if (abort.reason !== null) {
        return { kind: 'aborted', reason: abort.reason };
      }
      if (this.idleFired && this.lastTurnInterrupted) {
        this.props.writer.diagnostic(
          `Session closed after an interrupt: ${String(error)}`,
        );
        return { kind: 'idle', sessionId };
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
      this.inTurn = true;
      this.readSinceResult = false;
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

    const turnEnd = translator.turnEnd(message, this.interruptRequested);
    if (turnEnd === null) {
      return undefined;
    }
    this.coalescer.discard();
    writer.write(turnEnd);
    this.interruptRequested = false;
    this.inTurn = false;
    this.readSinceResult = this.followUpRead;
    this.followUpRead = false;
    this.lastTurnInterrupted = turnEnd.outcome === 'interrupted';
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
      (this.inTurn || this.readSinceResult)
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
