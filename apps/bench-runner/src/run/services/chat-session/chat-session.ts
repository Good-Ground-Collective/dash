import type {
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';
import type {
  FailedWork,
  SessionEnd,
} from '#src/run/definitions/work-outcome/work-outcome.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';

export interface ChatSession {
  /** The owner messages as the SDK's streaming prompt. */
  prompt(): AsyncIterable<SDKUserMessage>;
  /**
   * Hands one owner message to the running SDK session and keeps the idle timer from firing.
   * Returns false, changing nothing, when the session no longer takes messages.
   */
  receive(message: Pick<MessageLine, 'text' | 'images'>): boolean;
  /** Interrupts the running turn; ignored, with a diagnostic, when no turn runs. */
  interrupt(): Promise<void>;
  /** Stops a mission from being sent back to work; a plain chat has nothing to hold. */
  pause(): void;
  /** Lets a paused mission be sent back to work again. */
  resume(): void;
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
