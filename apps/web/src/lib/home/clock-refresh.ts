import { z } from 'zod';

const refreshHandlerSchema = z.custom<() => void>(
  (value) => value instanceof Function,
);

export const clockRefreshPropsSchema = z.object({
  refresh: refreshHandlerSchema.describe('Called whenever the time is stale.'),
  intervalMs: z.number().int().positive().default(60_000),
});

export type ClockRefreshProps = z.input<typeof clockRefreshPropsSchema>;

/** Keeps time-relative copy current in a tab left open: refreshes every interval and when the tab comes back into view. */
export class ClockRefresh {
  private readonly props: z.output<typeof clockRefreshPropsSchema>;

  constructor(props: ClockRefreshProps) {
    this.props = clockRefreshPropsSchema.parse(props);
  }

  /** Begins refreshing and returns the function that stops it. */
  start(): () => void {
    const { refresh, intervalMs } = this.props;
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(refresh, intervalMs);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }
}
