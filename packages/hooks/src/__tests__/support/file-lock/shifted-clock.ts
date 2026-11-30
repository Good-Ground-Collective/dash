import { vi } from 'vitest';

/** Date.now shifted forward, so a lock the test just took looks long dead without a wait. Undo it with `vi.restoreAllMocks`. */
export class ShiftedClock {
  private offsetMs = 0;

  constructor() {
    const real = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => real() + this.offsetMs);
  }

  shiftByAnHour(): void {
    this.offsetMs = ShiftedClock.HOUR_MS;
  }

  reset(): void {
    this.offsetMs = 0;
  }

  private static readonly HOUR_MS = 60 * 60 * 1_000;
}
