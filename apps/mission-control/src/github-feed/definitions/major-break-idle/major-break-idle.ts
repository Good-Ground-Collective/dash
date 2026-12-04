/** How long a watched workflow can go without a failing run before its major break is closed. */
export const majorBreakIdleDays = 7;

/** Slack on top of `majorBreakIdleDays`, so a still-broken workflow that runs weekly is not read as idle just before its next run lands (cron start delay, then the sync that reads it). Closing and reopening it would push a fresh notification each week. */
export const majorBreakIdleMarginDays = 1;

/** The days a failing run can be old and still open a major break. */
export const majorBreakCutoffDays =
  majorBreakIdleDays + majorBreakIdleMarginDays;
