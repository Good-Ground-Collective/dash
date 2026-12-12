import type { MissionStatus } from '#src/messages/mission/mission-status.js';

type Status = MissionStatus['payload']['status'];
type Item = Status['startable'][number];

const pathAfterBoundary =
  /(^|[ \t\n\v\f\r\u00a0(,:'"])((?:\/|~\/|[A-Za-z]:\\)[^ \t\n\v\f\r\u00a0,)'"]*(?: [^ \t\n\v\f\r\u00a0,)'":/\\]*[/\\][^ \t\n\v\f\r\u00a0,)'"]*)*)/g;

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
 * repository warning, a locator error in a top-level warning can name a path too, and a
 * settle reason or a cross-epic justification is free text a person typed.
 *
 * A path is a token that starts with `/`, `~/` or a Windows drive after the start of the
 * text, whitespace (space, tab, newline, vertical tab, form feed, carriage return or a
 * no-break space), `(`, `,`, `:`, `'` or `"`. It runs to the next whitespace, `,`, `)`,
 * `'`, `"` or the end, and it may continue across a single literal space into a next word
 * that contains `/` or `\` and has no `:`, `,`, `)` or quote before it, so that
 * `/Users/a/Client Work/api` is one path. The limit: a name with several spaces, such as
 * `My Client Work/api`, still leaks `Client Work/api`. A token starting with `//` is a
 * URL and stays. The Go twin in `mission_local_paths.go` follows the same rule, and both
 * read the cases in `fixtures/local-paths/cases.json`.
 */
export class MissionLocalPathRedactor {
  /** The text with every local path replaced by `[local path]`. */
  redactText(text: string): string {
    return text.replace(
      pathAfterBoundary,
      (match: string, boundary: string, path: string) =>
        path.startsWith('//') ? match : `${boundary}[local path]`,
    );
  }

  /**
   * A copy of the status with every local path replaced in reason details, repository
   * warnings, top-level warnings, settle reasons and cross-epic justifications.
   */
  redactStatus(status: Status): Status {
    const redacted = { ...status };

    for (const bucket of buckets) {
      redacted[bucket] = status[bucket].map((item) => this.redactItem(item));
    }

    redacted.warnings = status.warnings.map((warning) =>
      this.redactText(warning),
    );
    redacted.crossEpicEdges = status.crossEpicEdges.map((edge) => ({
      ...edge,
      justification:
        edge.justification === null
          ? null
          : this.redactText(edge.justification),
    }));

    if (status.repositories !== undefined) {
      redacted.repositories = status.repositories.map((entry) => ({
        ...entry,
        warning: entry.warning === null ? null : this.redactText(entry.warning),
      }));
    }

    if (status.run) {
      redacted.run = {
        ...status.run,
        settled: status.run.settled.map((settled) => ({
          ...settled,
          reason: this.redactText(settled.reason),
        })),
      };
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
