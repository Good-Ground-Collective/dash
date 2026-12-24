/**
 * Which turn a chat session is in, and whether an interrupt is pending. The SDK reads its prompt
 * eagerly, so a follow-up is read during the turn before it; this tracks that read-ahead.
 */
export class ChatTurnState {
  private inTurn = false;
  private interruptPending = false;
  /** A prompt message was read during the current turn, ahead of its result. */
  private followUpRead = false;
  /** A prompt message was read during the turn that just ended, so the next turn may already be running. */
  private readSinceResult = false;
  private interruptedLast = false;

  /** True once the turn's prompt or output was seen; unlike `turnMayBeRunning`, ignores a turn read ahead. */
  get running(): boolean {
    return this.inTurn;
  }

  /** True while a turn read ahead of the last result is still to show any output. */
  get readAheadPending(): boolean {
    return !this.inTurn && this.readSinceResult;
  }

  /** True when an interrupt was requested and the turn has not ended yet. */
  get interruptRequested(): boolean {
    return this.interruptPending;
  }

  /** True when the turn that last ended was interrupted. */
  get lastTurnInterrupted(): boolean {
    return this.interruptedLast;
  }

  /** True when the SDK may be running a turn, including one read ahead of the last result. */
  get turnMayBeRunning(): boolean {
    return this.inTurn || this.readSinceResult;
  }

  /** The SDK read a prompt message. */
  promptRead(): void {
    if (!this.inTurn) {
      this.interruptPending = false;
      this.readSinceResult = false;
    }
    this.followUpRead = this.inTurn;
    this.inTurn = true;
  }

  /** Main-session output arrived, so a turn is running. */
  activity(): void {
    this.inTurn = true;
    this.readSinceResult = false;
  }

  /** An interrupt was sent to the SDK. */
  interruptSent(): void {
    this.interruptPending = true;
  }

  /** Clears the pending interrupt after the SDK refused it. */
  interruptFailed(): void {
    this.interruptPending = false;
  }

  /** The turn's result arrived. */
  turnEnded(props: { interrupted: boolean }): void {
    this.interruptPending = false;
    this.inTurn = false;
    this.readSinceResult = this.followUpRead;
    this.followUpRead = false;
    this.interruptedLast = props.interrupted;
  }
}
