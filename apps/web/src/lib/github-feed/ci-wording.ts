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

  /** The seven characters of a commit hash that GitHub shows. */
  static shortSha(sha: string): string {
    return sha.slice(0, 7);
  }
}
