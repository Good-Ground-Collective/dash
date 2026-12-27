import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskOutcome } from '#src/tasks/definitions/task-states/task-states.ts';

/** How a run whose credential was taken away ends: as its bench reported, `cancelled`, `resumable` for a chat to carry on later, or `failed` as `credentials_revoked`. */
export type RevokedRunEnding =
  'as_reported' | 'cancelled' | 'resumable' | 'failed';

/**
 * The failures that only say a marked run could not go on: the revocation itself, a bench refused
 * the run's credentials (`credentials_unavailable`), and Claude refusing the token it held.
 */
const givingUpFailureCodes: readonly string[] = [
  'credentials_revoked',
  'credentials_unavailable',
  'claude_auth_failed',
];

type RevokedRun = Pick<Task, 'kind' | 'cancelRequestedAt' | 'stopRequestedAt'>;

/**
 * The rules for ending a marked run. A request to cancel, or to stop a mission, wins. Otherwise a
 * chat, and so a mission, that its bench had to give up carries on later, and any other ending of
 * it stands. A research task cannot carry on, so anything but an answer fails it.
 */
export class RevokedRunEndings {
  /** For a run whose bench reports it finished. */
  static ofFinish(
    run: RevokedRun,
    report: { outcome: TaskOutcome; failure?: { code: string } | undefined },
  ): RevokedRunEnding {
    if (RevokedRunEndings.askedToEnd(run)) {
      return 'cancelled';
    }
    if (run.kind !== 'chat') {
      return report.outcome === 'done' ? 'as_reported' : 'failed';
    }
    return RevokedRunEndings.gaveUp(report) ? 'resumable' : 'as_reported';
  }

  /** For a chat whose bench reports it `resumable`. */
  static ofRelease(run: RevokedRun): 'cancelled' | 'resumable' {
    return RevokedRunEndings.askedToEnd(run) ? 'cancelled' : 'resumable';
  }

  private static gaveUp(report: {
    outcome: TaskOutcome;
    failure?: { code: string } | undefined;
  }): boolean {
    if (report.outcome !== 'failed') {
      return report.outcome === 'cancelled';
    }
    return givingUpFailureCodes.includes(report.failure?.code ?? '');
  }

  private static askedToEnd(run: RevokedRun): boolean {
    return run.cancelRequestedAt !== null || run.stopRequestedAt !== null;
  }
}
