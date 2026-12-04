const secondsPerMinute = 60;
const secondsPerHour = 60 * secondsPerMinute;

/** The sentences the Read these lines panel shows, apart from the dates it words in the person's time zone. */
export class PullLinePicksWording {
  static suggestionsOnly(): string {
    return 'Suggestions, not a review';
  }

  static pickedAt(shortSha: string): string {
    return `Picked at ${shortSha}`;
  }

  static movedOn(): string {
    return 'The PR has new commits since';
  }

  static partOfDiff(): string {
    return 'Picked from part of the diff';
  }

  static noPicksYet(): string {
    return 'No picks yet.';
  }

  static nothingToPick(): string {
    return 'No hunks to pick from.';
  }

  static failed(): string {
    return 'Couldn’t pick lines.';
  }

  static off(): string {
    return 'Picks are off. Ask whoever runs Dash to set them up.';
  }

  static paused(resets: string): string {
    return `Picks paused: budget, resets ${resets}`;
  }

  static moreLines(count: number): string {
    return `+${count} more ${count === 1 ? 'line' : 'lines'}`;
  }

  static lineRange(props: { start: number; end: number }): string | null {
    if (props.start < 1) return null;
    return props.end > props.start
      ? `lines ${props.start}–${props.end}`
      : `line ${props.start}`;
  }

  static reEvaluate(): string {
    return 'Re-evaluate';
  }

  static reEvaluating(): string {
    return 'Re-evaluating…';
  }

  static signedOut(): string {
    return 'Your Dash session ended. Sign in to continue.';
  }

  static pullUnknown(): string {
    return 'Dash can’t find this pull request any more. Reload the page.';
  }

  static notStarted(): string {
    return 'Mission Control didn’t start a new pick. Try again.';
  }

  static rateLimited(waitSeconds: number | null): string {
    const wait =
      waitSeconds === null
        ? 'a few minutes'
        : PullLinePicksWording.wait(waitSeconds);
    return `You’ve re-evaluated this a lot lately. Try again in ${wait}.`;
  }

  /** A wait in the largest whole unit that covers it: “30 seconds”, “4 minutes”, “1 hour”. */
  private static wait(seconds: number): string {
    if (seconds < secondsPerMinute) {
      return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
    }
    if (seconds < secondsPerHour) {
      const minutes = Math.ceil(seconds / secondsPerMinute);
      return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
    }
    const hours = Math.ceil(seconds / secondsPerHour);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
}
