import type { MissionStatus } from '#src/messages/mission/mission-status.js';

type Status = MissionStatus['payload']['status'];
type Item = Status['startable'][number];

const pathAfterBoundary = /(^|[\s(,:'"])((?:\/|~\/|[A-Za-z]:\\)[^\s,)'"]*)/g;

const buckets = [
  'startable',
  'inFlight',
  'mergeable',
  'awaitingHuman',
  'blocked',
  'done',
] as const;

/**
 * Keeps the paths of a person's machine out of a mission status. flight-rules writes the
 * candidate clone paths of a repository with several clones into a reason detail and a
 * repository warning, and a locator error in a top-level warning can name a path too. A path
 * is a token that starts with `/`, `~/` or a Windows drive after the start of the text,
 * whitespace, `(`, `,`, `:`, `'` or `"`, and runs to the next whitespace, `,`, `)`, `'`, `"` or the end. A token
 * starting with `//` is a URL and stays. The Go twin in `mission_local_paths.go` follows the
 * same rule, and both read the cases in `fixtures/local-paths/cases.json`.
 */
export class MissionLocalPaths {
  /** The text with every local path replaced by `[local path]`. */
  redactText(text: string): string {
    return text.replace(
      pathAfterBoundary,
      (match: string, boundary: string, path: string) =>
        path.startsWith('//') ? match : `${boundary}[local path]`,
    );
  }

  /** A copy of the status with every local path in free text replaced. */
  redactStatus(status: Status): Status {
    const redacted = { ...status };

    for (const bucket of buckets) {
      redacted[bucket] = status[bucket].map((item) => this.redactItem(item));
    }

    redacted.warnings = status.warnings.map((warning) =>
      this.redactText(warning),
    );

    if (status.repositories !== undefined) {
      redacted.repositories = status.repositories.map((entry) => ({
        ...entry,
        warning: entry.warning === null ? null : this.redactText(entry.warning),
      }));
    }

    return redacted;
  }

  private redactItem(item: Item): Item {
    return {
      ...item,
      reasons: item.reasons.map((reason) => ({
        ...reason,
        detail: this.redactText(reason.detail),
      })),
    };
  }
}
