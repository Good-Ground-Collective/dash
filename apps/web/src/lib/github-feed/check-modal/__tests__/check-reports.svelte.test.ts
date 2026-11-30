import { describe, expect, it } from 'vitest';
import type {
  CheckJobReads,
  CheckJobReport,
} from '#lib/api/check-job/check-job.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { CheckReportsSvelte } from '#lib/github-feed/check-modal/check-reports.svelte.ts';

class Samples {
  static report(jobName: string): CheckJobReport {
    return {
      jobName,
      jobUrl: 'https://github.com/acme-labs/web/actions/runs/1/job/1',
      runNumber: 1,
      runUrl: 'https://github.com/acme-labs/web/actions/runs/1',
      branch: 'main',
      headSha: 'c0ffee2',
      commitMessage: null,
      conclusion: 'failure',
      startedAt: null,
      steps: [],
      failingStep: null,
    };
  }

  static async settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

class PendingReads implements CheckJobReads {
  readonly asked: number[] = [];
  private readonly waiting = new Map<
    number,
    {
      resolve: (report: CheckJobReport) => void;
      reject: (cause: Error) => void;
    }[]
  >();

  get(jobId: number): Promise<CheckJobReport> {
    this.asked.push(jobId);
    return new Promise((resolve, reject) => {
      this.waiting.set(jobId, [
        ...(this.waiting.get(jobId) ?? []),
        { resolve, reject },
      ]);
    });
  }

  answer(jobId: number, report: CheckJobReport): void {
    this.waiting.get(jobId)?.shift()?.resolve(report);
  }

  fail(jobId: number, cause: Error): void {
    this.waiting.get(jobId)?.shift()?.reject(cause);
  }
}

describe('CheckReportsSvelte', () => {
  it('shows nothing for a check that has no job', () => {
    const reads = new PendingReads();
    const reports = new CheckReportsSvelte({ reads });

    reports.show(null);

    expect(reads.asked).toEqual([]);
    expect(reports).toMatchObject({
      report: null,
      error: null,
      loading: false,
    });
  });

  it('does not let a slow read of the previous job overwrite the current one', async () => {
    const reads = new PendingReads();
    const reports = new CheckReportsSvelte({ reads });

    reports.show(1);
    reports.show(2);
    reads.answer(2, Samples.report('second'));
    await Samples.settle();
    reads.answer(1, Samples.report('first'));
    await Samples.settle();

    expect(reports.report?.jobName).toBe('second');
    expect(reports.loading).toBe(false);
  });

  it('reads a job once, however often it is shown again', async () => {
    const reads = new PendingReads();
    const reports = new CheckReportsSvelte({ reads });

    reports.show(1);
    reads.answer(1, Samples.report('first'));
    await Samples.settle();
    reports.show(2);
    reports.show(1);

    expect(reads.asked).toEqual([1, 2]);
    expect(reports.report?.jobName).toBe('first');
    expect(reports.loading).toBe(false);
  });

  it('says why a read failed, and tries again when the job is shown again', async () => {
    const reads = new PendingReads();
    const reports = new CheckReportsSvelte({ reads });

    reports.show(1);
    reads.fail(
      1,
      new MissionControlError({ path: 'check-jobs/1', status: 403 }),
    );
    await Samples.settle();
    expect(reports.error).toBe("Dash can't read logs for this repo");

    reports.show(2);
    reports.show(1);
    expect(reports.error).toBeNull();
    expect(reads.asked).toEqual([1, 2, 1]);

    reads.answer(1, Samples.report('first'));
    await Samples.settle();
    expect(reports.report?.jobName).toBe('first');
  });
});

describe('CheckReportsSvelte reads in flight', () => {
  it('reads a job once when it is shown again before the first read answers', () => {
    const reads = new PendingReads();
    const reports = new CheckReportsSvelte({ reads });

    reports.show(1);
    reports.show(2);
    reports.show(1);

    expect(reads.asked).toEqual([1, 2]);
  });

  it('gives the one shared read a single outcome, even when it fails after the revisit', async () => {
    const reads = new PendingReads();
    const reports = new CheckReportsSvelte({ reads });

    reports.show(1);
    reports.show(2);
    reports.show(1);
    reads.fail(
      1,
      new MissionControlError({ path: 'check-jobs/1', status: 429 }),
    );
    await Samples.settle();

    expect(reports.error).toBe(
      'GitHub is rate-limiting Dash; try again shortly',
    );
    expect(reports.report).toBeNull();
    expect(reports.loading).toBe(false);
  });
});
