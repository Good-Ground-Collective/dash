import type { CheckJobReport } from '@dash/integrations-core';

export const jobReportLifetimeMs = 10 * 60 * 1000;
const maxCachedReports = 200;

interface CachedReport {
  report: CheckJobReport;
  expiresAt: number;
}

/** Job reports held for ten minutes by job id, so reopening a failing check does not read GitHub again. The oldest go first once more than 200 are held. */
export class JobReportCache {
  private readonly reports = new Map<number, CachedReport>();

  get(jobId: number): CheckJobReport | null {
    const cached = this.reports.get(jobId);
    if (cached === undefined) {
      return null;
    }
    if (cached.expiresAt <= Date.now()) {
      this.reports.delete(jobId);
      return null;
    }
    return cached.report;
  }

  set(jobId: number, report: CheckJobReport): void {
    this.reports.delete(jobId);
    this.reports.set(jobId, {
      report,
      expiresAt: Date.now() + jobReportLifetimeMs,
    });

    for (const heldId of this.reports.keys()) {
      if (this.reports.size <= maxCachedReports) {
        break;
      }
      this.reports.delete(heldId);
    }
  }
}
