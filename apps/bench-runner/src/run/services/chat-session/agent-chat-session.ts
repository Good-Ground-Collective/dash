import type {
  Options,
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';
import { setImmediate } from 'node:timers/promises';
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
import type { ChatSettings } from '#src/run/services/chat-settings/chat-settings.ts';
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
  settings: z
    .custom<ChatSettings>()
    .describe('Changes the model and effort as messages ask.'),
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
  /** Settles once every message and interrupt so far has been passed on, in the order it came. */
  private inputChain: Promise<unknown> = Promise.resolve();
  /** The messages received and not yet queued, each waiting its turn or on its settings. */
  private unqueuedMessages = 0;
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
      this.props.queue.push(this.props.first);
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

  startOptions(options: Options): Options {
    return this.props.settings.startOptions(options);
  }

  receive(
    message: ChatInput & Pick<MessageLine, 'settings'>,
  ): Promise<boolean> {
    this.stopIdleTimer();
    this.props.mission?.messageReceived();

    const receivedAt = Date.now();
    this.unqueuedMessages += 1;
    return this.inOrder(async () => {
      await this.props.settings.apply(message.settings, receivedAt);
      this.unqueuedMessages -= 1;
      return this.props.queue.push(message);
    });
  }

  async interrupt(): Promise<void> {
    const { answered } = await this.inOrder(() => ({
      answered: this.sendInterrupt(),
    }));
    await answered;
  }

  afterEarlierInput(): Promise<void> {
    return this.inOrder(() => undefined);
  }

  async drive(props: {
    query: AgentQueryHandle;
    observe: (message: SDKMessage) => FailedWork | null;
    abort: RunAbort;
  }): Promise<SessionEnd> {
    const { query, observe, abort } = props;
    this.handle = query;
    this.props.settings.attach(query);
    this.followStop(abort);
    if (!this.turn.running && !this.messageWaiting()) {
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
    if (!this.messageWaiting()) {
      this.props.stepMessages.askWhileIdle();
    }
    this.spend.record(turnEnd);
    this.turn.turnEnded({ interrupted: turnEnd.outcome === 'interrupted' });
    this.sessionId = turnEnd.sessionId;
    if (mission !== null || !this.messageWaiting()) {
      this.awaitNextTurn();
    }
  }

  /**
   * Runs `step` once the steps asked before it have run. The next one waits one more turn of the
   * event loop, so that the SDK has read a queued message before anything is asked after it.
   */
  private inOrder<T>(step: () => T | Promise<T>): Promise<T> {
    const done = this.inputChain.then(step);
    this.inputChain = done.then(() => setImmediate());
    return done;
  }

  /** Sends an interrupt when a turn runs; settles once the SDK answered, and never rejects. */
  private async sendInterrupt(): Promise<void> {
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

  /**
   * Closes a stopped mission's input. An overdue one also has its SDK process ended, since a
   * hung turn or background task would otherwise keep the session open.
   */
  private followStop(abort: RunAbort): void {
    void this.props.mission?.stopped.then(async (end) => {
      await this.endMissionInput();
      if (end === 'overdue') {
        abort.endSession();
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
        await this.endMissionInput();
      }
    } catch (error) {
      this.props.writer.diagnostic(
        `Mission status check failed: ${String(error)}`,
      );
    }
  }

  /** Closes the input of a mission that is over, after any message still on its way in. */
  private async endMissionInput(): Promise<void> {
    while (this.unqueuedMessages > 0) {
      await this.inputChain;
    }
    this.missionOver = true;
    this.props.queue.close();
  }

  /** Whether a message is still to be read: queued, or still on its way to the queue. */
  private messageWaiting(): boolean {
    return this.unqueuedMessages > 0 || this.props.queue.hasUnread();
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
