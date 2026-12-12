import type { MissionStatus } from '#src/messages/mission/mission-status.js';

type Status = MissionStatus['payload']['status'];
type Item = Status['startable'][number];

const pathAfterBoundary =
  /(^|[ \t\n\v\f\r\u00a0(,:'\"=`\[<;])(?:(\/\/[^/ \t\n\v\f\r\u00a0,)'\"`\]>][^ \t\n\v\f\r\u00a0,)'\"`\]>]*)|((?:\/+[^/ \t\n\v\f\r\u00a0,)'\"`\]>]+\/|~\/|[A-Za-z]:\\)[^ \t\n\v\f\r\u00a0,)'\"`\]>]*(?: +[^ \t\n\v\f\r\u00a0,)'\":`\]>/\\]*[/\\][^ \t\n\v\f\r\u00a0,)'\"`\]>]*)*))/g;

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
 * After the start of the text, whitespace (space, tab, newline, vertical tab, form feed,
 * carriage return or a no-break space), `(`, `[`, `<`, `,`, `:`, `;`, `'`, `"`, a backtick
 * or `=`, a URL alternative is tried first: `//` and a character that is not `/`,
 * whitespace, `,`, `)`, `]`, `>`, a backtick or a quote, up to the next whitespace, `,`,
 * `)`, `]`, `>`, backtick or quote. It stays as it is and never takes the space
 * continuation. Otherwise a token that starts with `/` (one or more, then a name and a
 * second `/`, so a rooted path needs two segments), `~/` or a Windows drive is a path.
 * It runs to the next whitespace, `,`, `)`, `]`, `>`, `'`, `"`, backtick or the end,
 * and it may continue across one or more literal spaces (not tabs or newlines) into a next
 * word that contains `/` or `\` and has no `:`, `,`, `)`, `]`, `>`, backtick or quote
 * before it, so `/Users/a/Client Work/api` is one path. The path alternative is replaced,
 * decided by which group matched. `///` is not a URL, so `file:///Users/a/x` loses its
 * path.
 *
 * The known limits: a name with several spaces, such as `My Client Work/api`, still leaks
 * `Client Work/api`; a slashed word after a path, such as `/Users/a/x acme/repo more`
 * giving `[local path] more`, is swallowed, which over-redacts and leaks nothing;
 * `file://host/path`, with a host, stays as a URL; and a single-segment absolute path such
 * as `/tmp` is not redacted. The Go twin in `mission_local_paths.go` follows the same rule,
 * and both read `fixtures/local-paths/cases.json`.
 */
export interface MissionLocalPathRedactor {
  /** The text with every local path replaced by `[local path]`. */
  redactText(text: string): string;

  /**
   * A copy of the status with every local path replaced in reason details, repository
   * warnings, top-level warnings, settle reasons and cross-epic justifications.
   */
  redactStatus(status: Status): Status;
}

/** A `MissionLocalPathRedactor` that finds paths with one regular expression. */
export class PatternMissionLocalPathRedactor implements MissionLocalPathRedactor {
  redactText(text: string): string {
    return text.replace(
      pathAfterBoundary,
      (match: string, boundary: string, url: string | undefined) =>
        url === undefined ? `${boundary}[local path]` : match,
    );
  }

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

export const missionLocalPathRedactor: MissionLocalPathRedactor =
  new PatternMissionLocalPathRedactor();
