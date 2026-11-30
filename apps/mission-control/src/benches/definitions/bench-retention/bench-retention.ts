/** How long raw samples stay at full detail. */
export const benchSampleRetentionHours = 48;

/** How long the 5-minute rollups stay after their samples are gone. */
export const benchRollupRetentionDays = 90;

/** The width of one rollup window, in minutes. Windows start on multiples of it from the UTC epoch. */
export const benchRollupIntervalMinutes = 5;
