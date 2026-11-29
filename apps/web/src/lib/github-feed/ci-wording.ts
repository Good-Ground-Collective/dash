const dayMilliseconds = 24 * 60 * 60 * 1000;

/** The words the CI tab uses for how long and how many. */
export class CiWording {
  /** “failing for 3 days”, “failing for 1 day”, or “failing for under a day”. */
  static failingFor(props: { since: Date | null; now: Date }): string {
    if (props.since === null) return 'failing';
    const days = Math.floor(
      (props.now.getTime() - props.since.getTime()) / dayMilliseconds,
    );
    if (days < 1) return 'failing for under a day';
    return `failing for ${days} ${days === 1 ? 'day' : 'days'}`;
  }

  /** The first line of a commit message, which is all the failure modal shows of it. */
  static firstLine(message: string): string {
    return message.split(/\r?\n/u, 1)[0]?.trim() ?? '';
  }

  /** Why a job shows no failed step, from how GitHub says the job as a whole ended. */
  static withoutFailingStep(conclusion: string | null): string {
    if (conclusion === 'cancelled')
      return 'This job was cancelled before a step failed.';
    if (conclusion === 'timed_out')
      return 'This job timed out before a step failed.';
    if (conclusion === 'skipped') return 'This job was skipped.';
    if (conclusion === 'failure')
      return 'This job failed before any step reported a failure.';
    return 'GitHub marked no step of this job as failed.';
  }

  /** The seven characters of a commit hash that GitHub shows. */
  static shortSha(sha: string): string {
    return sha.slice(0, 7);
  }
}
