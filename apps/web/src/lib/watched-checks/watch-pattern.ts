/** A watch rule's patterns: a check or workflow name to match exactly, or a prefix ending in `*`, and the repositories the rule covers. Mission Control matches the same way. */
export class WatchPattern {
  /** Whether `pattern` covers the check named `checkName`. */
  static matches(props: { pattern: string; checkName: string }): boolean {
    if (props.pattern.endsWith('*')) {
      return props.checkName.startsWith(props.pattern.slice(0, -1));
    }
    return props.checkName === props.pattern;
  }

  /** Whether a rule's repository `pattern`, a name or `owner/name` or a prefix ending in `*`, covers the repository, whatever its case. A pattern without an owner is compared with the repository's name alone. */
  static coversRepository(props: {
    pattern: string;
    repository: string;
  }): boolean {
    const repository = props.repository.toLowerCase();
    const subject = props.pattern.includes('/')
      ? repository
      : (repository.split('/')[1] ?? repository);
    return WatchPattern.matches({
      pattern: props.pattern.toLowerCase(),
      checkName: subject,
    });
  }

  /** Which repositories a rule covers, in words. */
  static repositories(pattern: string): string {
    if (!pattern.endsWith('*')) {
      return `Repo “${pattern}”`;
    }
    const prefix = pattern.slice(0, -1);
    return prefix === '' ? 'Every repo' : `Repos starting with “${prefix}”`;
  }

  /** What the rule covers, in words. */
  static meaning(pattern: string): string {
    if (!pattern.endsWith('*')) {
      return 'Exact check name';
    }
    const prefix = pattern.slice(0, -1);
    return prefix === '' ? 'Every check' : `Check name starts with “${prefix}”`;
  }
}
