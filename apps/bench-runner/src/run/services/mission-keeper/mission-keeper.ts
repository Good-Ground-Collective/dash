import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

/**
 * What follows a mission's turn: `end` when the mission is over, `continue` when a continuation
 * prompt is scheduled, `wait` when something else moves the session on or holds it.
 */
export type MissionDecision = 'continue' | 'end' | 'wait';

/**
 * How a stopped mission's session closes: `exited` once its run is gone and nothing runs in the
 * background, `overdue` when it did not get there in time.
 */
export type MissionStopEnd = 'exited' | 'overdue';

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
  /**
   * Lifts a pause and sends the mission back to work at once, its back-off at the shortest. No
   * continuation is pushed while a message waits to be read, since that one starts the next turn.
   * Does nothing to a mission that was not paused, unless `releasedHold` says its run was held.
   */
  resume(releasedHold?: boolean): void;
  /**
   * A stop is under way: no continuation follows, and a run that is gone does not end the mission
   * until `stop` has sent it to its exit step.
   */
  stopRequested(): void;
  /** Sends the mission to orchestrate's exit step. No continuation follows. */
  stop(): void;
  /** Settles when a stopped mission's session is to close outside a turn end; else never. */
  readonly stopped: Promise<MissionStopEnd>;
  /** Ends the keeping when the session closes. */
  close(): void;
}
