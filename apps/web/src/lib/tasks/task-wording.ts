import { taskBenchSlotRange } from '#lib/api/tasks/task-contracts.ts';

const failureReasons = new Map<string, string>([
  ['bench_lost', 'The bench stopped answering'],
  ['time_limit', 'Ran past its time limit'],
  ['silence_limit', 'The chat went quiet for too long'],
  ['bench_removed', 'The bench was removed'],
  ['no_clone', 'No clone of the repository on that bench'],
  ['credentials_unavailable', "Couldn't get its credentials"],
  ['credentials_revoked', 'Its credentials were revoked'],
]);

const dateTime = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/** How the Tasks pages word what Mission Control reports about a task. */
export class TaskWording {
  /** “Failed: Ran past its time limit”, or just “Failed” when the reason has no wording. */
  static failedLabel(code: string | null): string {
    const reason = TaskWording.failureReason(code);
    return reason === null ? 'Failed' : `Failed: ${reason}`;
  }

  /** “Waiting for Studio Mac”: a queued task whose bench is offline or cannot run it. */
  static waitingForBench(benchName: string): string {
    return `Waiting for ${benchName}`;
  }

  /** A queued task whose starter has no Claude token it can run on. */
  static waitingForClaudeToken(): string {
    return 'Waiting for a Claude token';
  }

  /** “2 of 4 in use”: how many of a bench's slots its tasks take. */
  static slotsInUse(slots: { capacity: number; used: number }): string {
    return `${slots.used} of ${slots.capacity} in use`;
  }

  /** “Slots must be 1 to 32”: why a bench's slots were not saved, whatever was wrong with them. */
  static slotsRefused(): string {
    return `Slots must be ${taskBenchSlotRange.min} to ${taskBenchSlotRange.max}`;
  }

  /** Why a bench cannot be picked for a task, or `null` when it can. */
  static benchRefusal(bench: {
    allowed: boolean;
    ready: boolean;
    reason: string | null;
    refusalCode?: string | null | undefined;
  }): string | null {
    if (bench.refusalCode === 'TASK_BENCH_PERSONAL') {
      return 'Personal to the person who paired it';
    }
    if (!bench.allowed) return 'Pair again to allow tasks';
    if (bench.ready) return null;
    return `Cannot run tasks: ${bench.reason ?? 'the bench is not ready'}`;
  }

  /** A time as UTC, such as “Jan 5, 2026, 3:04 PM UTC”. */
  static time(iso: string): string {
    return `${dateTime.format(new Date(iso))} UTC`;
  }

  private static failureReason(code: string | null): string | null {
    if (code === null) return null;
    return failureReasons.get(code) ?? null;
  }
}
