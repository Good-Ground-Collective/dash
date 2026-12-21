export interface ClaudeVersionCheck {
  /** Resolves when the claude at `claudePath` is new enough; rejects otherwise. */
  assertSupported(claudePath: string): Promise<void>;
}
