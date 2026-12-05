/** A short physical confirmation that an answer went. Best effort: never throws and never reports whether the device felt it. */
export interface SendHaptic {
  confirmSent(): void;
}
