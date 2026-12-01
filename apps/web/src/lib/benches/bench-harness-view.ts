import { z } from 'zod';
import type {
  BenchCommandRecord,
  BenchHarnessMatrix,
} from '#lib/api/benches/harness-updates-contracts.ts';

const harnessNames = new Map<string, string>([
  ['claude-code', 'Claude Code'],
  ['codex', 'Codex'],
  ['gemini-cli', 'Gemini CLI'],
  ['cursor-agent', 'Cursor Agent'],
  ['opencode', 'opencode'],
  ['aider', 'Aider'],
  ['copilot-cli', 'Copilot CLI'],
]);

/**
 * How long after it was requested an unfinished update is taken as abandoned: the daemon waits up to 30 minutes for the harness to be idle and then runs for up to 15. Mission Control ends such an update when the next one is requested, and holds the same figure as `benchCommandAbandonedAfterMilliseconds`.
 */
export const abandonedAfterMilliseconds = 2 * 60 * 60 * 1000;

/** How the latest update of a harness stands, worded for the panel. */
export interface HarnessUpdateView {
  label: string;
  /** What the update printed when it failed. Untrusted text from the bench. */
  detail: string | null;
  /** Whether the update is still pending or running, and not yet taken as abandoned. */
  unfinished: boolean;
}

export interface HarnessRowView {
  id: string;
  name: string;
  installedVersion: string;
  /** “Up to date”, “2.2.0 available” or “Latest version unknown”. */
  versionSummary: string;
  behind: boolean;
  /** Whether to offer the Update button: the bench may be updated, Dash can update this harness, it is not known to be current, and no update of it is unfinished. */
  canRequest: boolean;
  /** How the latest update went, or `null` when none was asked for. */
  update: HarnessUpdateView | null;
}

const viewPropsSchema = z.object({
  matrix: z.custom<BenchHarnessMatrix>(),
  now: z
    .date()
    .default(() => new Date())
    .describe('The time updates are measured against, fixed by tests.'),
});

/** One bench's harness versions and updates as the panel words them. */
export class BenchHarnessView {
  private readonly matrix: BenchHarnessMatrix;
  private readonly now: Date;

  constructor(props: z.input<typeof viewPropsSchema>) {
    const parsed = viewPropsSchema.parse(props);
    this.matrix = parsed.matrix;
    this.now = parsed.now;
  }

  /** Whether Dash offers updates for this bench. A bench paired without the permission shows versions only. */
  get canUpdate(): boolean {
    return this.matrix.canUpdate;
  }

  get rows(): HarnessRowView[] {
    return this.matrix.harnesses.map((harness) => {
      const latestCommand = harness.latestCommand;
      const abandoned =
        latestCommand !== null && this.isAbandoned(latestCommand);
      const unfinished =
        !abandoned &&
        (latestCommand?.status === 'pending' ||
          latestCommand?.status === 'running');
      return {
        id: harness.id,
        name: harnessNames.get(harness.id) ?? harness.id,
        installedVersion: harness.installedVersion,
        versionSummary: BenchHarnessView.versionSummary(harness),
        behind: harness.behind === true,
        canRequest:
          this.matrix.canUpdate &&
          harness.updatable &&
          harness.behind !== false &&
          !unfinished,
        update:
          latestCommand === null
            ? null
            : abandoned
              ? BenchHarnessView.unanswered()
              : BenchHarnessView.update(latestCommand),
      };
    });
  }

  /** Whether any update is still pending or running, so the page should look again soon. */
  get hasUnfinishedUpdate(): boolean {
    return this.rows.some((row) => row.update?.unfinished === true);
  }

  private isAbandoned(command: BenchCommandRecord): boolean {
    return (
      (command.status === 'pending' || command.status === 'running') &&
      this.now.getTime() - Date.parse(command.requestedAt) >
        abandonedAfterMilliseconds
    );
  }

  private static unanswered(): HarnessUpdateView {
    return {
      label: 'The bench never answered the earlier update request',
      detail: null,
      unfinished: false,
    };
  }

  private static versionSummary(harness: {
    latestVersion: string | null;
    behind: boolean | null;
  }): string {
    if (harness.latestVersion === null || harness.behind === null) {
      return 'Latest version unknown';
    }
    return harness.behind ? `${harness.latestVersion} available` : 'Up to date';
  }

  private static update(command: BenchCommandRecord): HarnessUpdateView {
    switch (command.status) {
      case 'pending':
        return {
          label: 'Update requested, waiting for the bench',
          detail: null,
          unfinished: true,
        };
      case 'running':
        return {
          label: 'Updating, once agents using it finish',
          detail: null,
          unfinished: true,
        };
      case 'succeeded':
        return {
          label:
            command.versionAfter === null
              ? 'Updated'
              : `Updated to ${command.versionAfter}`,
          detail: null,
          unfinished: false,
        };
      case 'deferred':
        return {
          label: 'Deferred: an agent kept using it',
          detail: null,
          unfinished: false,
        };
      case 'failed':
        return {
          label: 'Update failed',
          detail: command.outputTail,
          unfinished: false,
        };
    }
  }
}
