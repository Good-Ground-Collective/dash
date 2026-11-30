import type { DueWork } from '#src/contracts/due-work/due-work-records.ts';

/**
 * Reads the open work assigned to the person a site credential acts as that is due by the end
 * of the current week, which includes anything overdue. `site` is an address already in its
 * proper form. Rejects with `TrackerRateLimitedError` when the provider's budget for the
 * credential is used up.
 */
export interface DueWorkReader {
  read(props: { site: string; email: string; token: string }): Promise<DueWork>;
}
