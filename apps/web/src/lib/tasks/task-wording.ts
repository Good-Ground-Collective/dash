const failureReasons = new Map<string, string>([
  ['bench_lost', 'The bench stopped answering'],
  ['time_limit', 'Ran past 30 minutes'],
  ['bench_removed', 'The bench was removed'],
  ['no_clone', 'No clone of the repository on that bench'],
]);

const dateTime = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/** How the Tasks pages word what Mission Control reports about a task. */
export class TaskWording {
  /** A sentence for why a task failed, from the reason Mission Control stored. */
  static failureReason(code: string | null): string {
    if (code === null) return 'Failed';
    return failureReasons.get(code) ?? 'Failed';
  }

  /** “Failed: Ran past 30 minutes”, or just “Failed” when the reason has no wording. */
  static failedLabel(code: string | null): string {
    const reason = TaskWording.failureReason(code);
    return reason === 'Failed' ? reason : `Failed: ${reason}`;
  }

  /** “Waiting for Studio Mac”: a queued task whose bench is offline. */
  static waitingForBench(benchName: string): string {
    return `Waiting for ${benchName}`;
  }

  /** Why a bench cannot be picked for a task, or `null` when it can. */
  static benchRefusal(bench: {
    allowed: boolean;
    ready: boolean;
    reason: string | null;
  }): string | null {
    if (!bench.allowed) return 'Pair again to allow tasks';
    if (bench.ready) return null;
    return `Cannot run tasks: ${bench.reason ?? 'the bench is not ready'}`;
  }

  /** A time as UTC, such as “Jan 5, 2026, 3:04 PM UTC”. */
  static time(iso: string): string {
    return `${dateTime.format(new Date(iso))} UTC`;
  }
}
