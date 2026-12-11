import { ClockRefresh } from '#lib/clock/clock-refresh.ts';

/** A clock that ticks every second for a permission card's countdown. Read `now` inside a reactive scope. */
export class PermissionClockSvelte {
  private current = $state(new Date());

  get now(): Date {
    return this.current;
  }

  /** Starts ticking and returns the function that stops it. */
  start(): () => void {
    this.current = new Date();
    return new ClockRefresh({
      intervalMs: 1000,
      refresh: () => {
        this.current = new Date();
      },
    }).start();
  }
}
