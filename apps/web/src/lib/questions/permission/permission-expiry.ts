const second = 1000;
const minute = 60 * second;

/** When a permission ask stops being answerable, and what the card says about it. */
export class PermissionExpiry {
  /** How far the person's clock may run behind Mission Control's, so a close within this long of `expiresAt` still reads as the ask expiring. */
  static readonly CLOCK_SKEW_MS = 10 * second;

  /** Whether the ask can no longer be answered at `now`. */
  static isPast(props: { expiresAt: Date; now: Date }): boolean {
    return props.now.getTime() >= props.expiresAt.getTime();
  }

  /** Whether a close at `closedAt` was the ask running out, as opposed to the agent withdrawing it with time left. */
  static closedByExpiry(props: { expiresAt: Date; closedAt: Date }): boolean {
    return (
      props.closedAt.getTime() >=
      props.expiresAt.getTime() - PermissionExpiry.CLOCK_SKEW_MS
    );
  }

  /** “14m 32s left”, “45s left” under a minute, and “Expired” from `expiresAt` on. */
  static timeLeft(props: { expiresAt: Date; now: Date }): string {
    const remaining = props.expiresAt.getTime() - props.now.getTime();
    if (remaining <= 0) return 'Expired';
    const seconds = Math.ceil(remaining / second);
    if (remaining < minute) return `${seconds}s left`;
    return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s left`;
  }
}
