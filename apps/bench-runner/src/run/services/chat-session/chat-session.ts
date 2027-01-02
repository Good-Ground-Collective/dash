import type {
  Options,
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';
import type {
  FailedWork,
  SessionEnd,
} from '#src/run/definitions/work-outcome/work-outcome.ts';
import type { ChatInput } from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';

export interface ChatSession {
  /** The owner messages as the SDK's streaming prompt. */
  prompt(): AsyncIterable<SDKUserMessage>;
  /** The session's options, with what messages asked of its settings before it existed. */
  startOptions(options: Options): Options;
  /**
   * Hands one owner message to the SDK session and keeps the idle timer from firing. Messages and
   * interrupts are passed on in the order these calls are made, a message once its settings have
   * been tried. Resolves false, queueing nothing, when the session no longer takes messages.
   */
  receive(message: ChatInput & Pick<MessageLine, 'settings'>): Promise<boolean>;
  /**
   * Interrupts the running turn once the messages received before it are queued; ignored, with a
   * diagnostic, when no turn runs then.
   */
  interrupt(): Promise<void>;
  /** Resolves once the messages and interrupts handed over before this call were passed on. */
  afterEarlierInput(): Promise<void>;
  /**
   * Plays every SDK message of the session as protocol lines. Each `result` ends one turn, not
   * the session. Ends when the run aborts, the SDK stops, `observe` returns a failure, the mission
   * of a mission chat is over, or a plain chat got no message for the idle timeout.
   */
  drive(props: {
    query: AgentQueryHandle;
    observe: (message: SDKMessage) => FailedWork | null;
    abort: RunAbort;
  }): Promise<SessionEnd>;
}
