import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

/**
 * What follows a mission's turn: `end` when the mission is over, `continue` when a continuation
 * prompt is scheduled, `wait` when something else moves the session on or holds it.
 */
export type MissionDecision = 'continue' | 'end' | 'wait';

/** Keeps a mission chat going between turns, until flight-rules says the mission is over. */
export interface MissionKeeper {
  /** Reads the mission's status now that no turn runs, and schedules what comes next. */
  turnEnded(): Promise<MissionDecision>;
  /** A turn is running, so no continuation is due. */
  turnStarted(): void;
  /** The owner wrote: drops the continuation due and starts the back-off over. */
  messageReceived(): void;
  /** Follows the SDK's background tasks, which hold the continuation while any runs. */
  observe(message: SDKMessage): void;
  /** Holds every continuation until `resume`. */
  pause(): void;
  /** Lifts a pause, with the back-off at its shortest. */
  resume(): void;
  /** Ends the keeping when the session closes. */
  close(): void;
}
