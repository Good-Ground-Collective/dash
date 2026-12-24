import type {
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';
import type {
  ChatLife,
  FailedWork,
  SessionEnd,
} from '#src/run/definitions/work-outcome/work-outcome.ts';
import type {
  ChatInput,
  ChatInputQueue,
} from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import type { ChatMessageTranslator } from '#src/run/services/chat-message-translator/chat-message-translator.ts';
import { ChatSpend } from '#src/run/services/chat-session/chat-spend.ts';
import { ChatTurnState } from '#src/run/services/chat-session/chat-turn-state.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import type { MissionKeeper } from '#src/run/services/mission-keeper/mission-keeper.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import type { StepMessages } from '#src/run/services/step-messages/step-messages.ts';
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
  stepMessages: z
    .custom<Pick<StepMessages, 'askWhileIdle'>>()
    .describe('Asks for the waiting messages whenever no turn runs.'),
  idleTimeoutMs: z
    .number()
    .int()
    .positive()
    .describe('How long a plain chat waits for a message after a turn ends.'),
  mission: z
    .custom<MissionKeeper>()
    .nullable()
    .describe('Keeps a mission chat going, or null for a plain chat.'),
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
  private missionOver = false;
  private sessionId: string | undefined;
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
      if (message.origin?.kind === 'auto-continuation') {
        this.props.writer.write({ type: 'turn.start' });
      }
      this.turn.promptRead();
      yield message;
    }
  }

  receive(message: ChatInput): boolean {
    if (!this.props.queue.push(message)) {
      return false;
    }
    this.stopIdleTimer();
    this.props.mission?.messageReceived();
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
    this.followStop(abort);
    if (!this.turn.running && !this.props.queue.hasUnread()) {
      this.props.stepMessages.askWhileIdle();
      this.awaitNextTurn();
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
        this.play(message);
      }
      if (this.missionOver) {
        return { kind: 'mission-ended', ...this.life() };
      }
      return this.idleFired
        ? { kind: 'idle', ...this.life() }
        : { kind: 'finished', summary: null, artifact: null };
    } catch (error) {
      if (abort.reason !== null) {
        return { kind: 'aborted', reason: abort.reason };
      }
      if (this.missionOver) {
        this.props.writer.diagnostic(
          `Session closed after the mission ended: ${String(error)}`,
        );
        return { kind: 'mission-ended', ...this.life() };
      }
      if (this.idleFired && this.turn.lastTurnInterrupted) {
        this.props.writer.diagnostic(
          `Session closed after an interrupt: ${String(error)}`,
        );
        return { kind: 'idle', ...this.life() };
      }
      throw error;
    } finally {
      this.stopIdleTimer();
      this.props.mission?.close();
      this.coalescer.discard();
    }
  }

  private play(message: SDKMessage): void {
    const { translator, writer, mission } = this.props;

    mission?.observe(message);
    if (this.isTurnActivity(message)) {
      if (this.turn.readAheadPending) {
        writer.write({ type: 'turn.start' });
      }
      this.turn.activity();
      this.stopIdleTimer();
      mission?.turnStarted();
    }

    const delta = translator.delta(message);
    if (delta !== null) {
      this.coalescer.add(delta);
      return;
    }

    const blocks = translator.blocks(message);
    if (blocks.length > 0) {
      this.coalescer.discard();
      for (const line of blocks) {
        writer.write(line);
      }
      return;
    }

    const turnEnd = translator.turnEnd(message, this.turn.interruptRequested);
    if (turnEnd === null) {
      return;
    }
    this.coalescer.discard();
    writer.write(turnEnd);
    if (!this.props.queue.hasUnread()) {
      this.props.stepMessages.askWhileIdle();
    }
    this.spend.record(turnEnd);
    this.turn.turnEnded({ interrupted: turnEnd.outcome === 'interrupted' });
    this.sessionId = turnEnd.sessionId;
    if (mission !== null || !this.props.queue.hasUnread()) {
      this.awaitNextTurn();
    }
  }

  /**
   * Closes a stopped mission's input. An overdue one also has its SDK process ended, since a
   * hung turn or background task would otherwise keep the session open.
   */
  private followStop(abort: RunAbort): void {
    void this.props.mission?.stopped.then((end) => {
      this.missionOver = true;
      this.props.queue.close();
      if (end === 'overdue') {
        abort.controller.abort();
      }
    });
  }

  /**
   * A plain chat waits for its owner, up to the idle timeout. A mission never idles out: it is sent
   * back to work, or its input closes once it is over, which lets running background tasks finish.
   */
  private awaitNextTurn(): void {
    const { mission } = this.props;
    if (mission === null) {
      this.startIdleTimer();
      return;
    }
    void this.followMission(mission);
  }

  private async followMission(mission: MissionKeeper): Promise<void> {
    try {
      if ((await mission.turnEnded()) === 'end') {
        this.missionOver = true;
        this.props.queue.close();
      }
    } catch (error) {
      this.props.writer.diagnostic(
        `Mission status check failed: ${String(error)}`,
      );
    }
  }

  private life(): ChatLife {
    return { sessionId: this.sessionId, ...this.spend.fields };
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
