import { z } from 'zod';
import type {
  CheckJobReads,
  CheckJobReport,
} from '#lib/api/check-job/check-job.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const checkReportsPropsSchema = z.object({
  reads: z.custom<CheckJobReads>(),
});

export type CheckReportsProps = z.input<typeof checkReportsPropsSchema>;

/** The report of the check the modal is showing: loaded on demand, kept once loaded, and never overwritten by a slower read of a check the viewer has moved on from. */
export class CheckReportsSvelte {
  private readonly reads: CheckJobReads;
  private readonly loaded = new Map<number, CheckJobReport>();
  private readonly inFlight = new Map<number, Promise<CheckJobReport>>();
  private shownJobId: number | null = null;
  private currentReport = $state<CheckJobReport | null>(null);
  private currentError = $state<string | null>(null);
  private isLoading = $state(false);

  constructor(props: CheckReportsProps) {
    this.reads = checkReportsPropsSchema.parse(props).reads;
  }

  get report(): CheckJobReport | null {
    return this.currentReport;
  }

  get error(): string | null {
    return this.currentError;
  }

  get loading(): boolean {
    return this.isLoading;
  }

  /** Shows the report of `jobId`, or nothing for a check that has no job. A job already being read is not read again; a failed read is tried again the next time the job is shown. */
  show(jobId: number | null): void {
    this.shownJobId = jobId;
    this.currentReport = null;
    this.currentError = null;
    this.isLoading = false;
    if (jobId === null) return;

    const cached = this.loaded.get(jobId);
    if (cached !== undefined) {
      this.currentReport = cached;
      return;
    }

    this.isLoading = true;
    this.readOnce(jobId)
      .then((value) => {
        if (this.shownJobId === jobId) this.currentReport = value;
      })
      .catch((cause: unknown) => {
        if (this.shownJobId === jobId)
          this.currentError = CheckReportsSvelte.failureMessage(cause);
      })
      .finally(() => {
        if (this.shownJobId === jobId) this.isLoading = false;
      });
  }

  private readOnce(jobId: number): Promise<CheckJobReport> {
    const pending = this.inFlight.get(jobId);
    if (pending !== undefined) return pending;

    const read = this.reads.get(jobId).then((value) => {
      this.loaded.set(jobId, value);
      return value;
    });
    this.inFlight.set(jobId, read);
    const settled = (): void => {
      this.inFlight.delete(jobId);
    };
    read.then(settled, settled);
    return read;
  }

  private static failureMessage(cause: unknown): string {
    if (cause instanceof MissionControlError && cause.status === 403)
      return "Dash can't read logs for this repo";
    if (cause instanceof MissionControlError && cause.status === 429)
      return 'GitHub is rate-limiting Dash; try again shortly';
    return 'Could not load this check. Try opening it on GitHub.';
  }
}
