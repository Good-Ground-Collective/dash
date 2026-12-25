/**
 * What the owner asks of a running mission from Dash. Each is carried out apart from the
 * session's turns, so it works while one runs, and in the order it was asked. A pause or resume
 * asked after a stop is ignored.
 */
export interface MissionControls {
  /** Holds the mission's run and stops continuations; a failed hold leaves it unpaused. */
  pause(): Promise<void>;
  /**
   * Releases the hold and sends the mission back to work at once, when it was paused or its run
   * was held.
   */
  resume(): Promise<void>;
  /** Stops the mission's run and sends it to its exit step, even when the command fails. */
  stop(): Promise<void>;
}
