import { z } from 'zod';
import type {
  BenchCommandRecord,
  BenchHarnessMatrix,
} from '#lib/api/benches/harness-updates-contracts.ts';
import type { HarnessCellStatus } from '#lib/benches/harnesses/harness-matrix.ts';

/**
 * How long after it was requested an unfinished update is taken as abandoned: the daemon waits up to 30 minutes for the harness to be idle and then runs for up to 15. Mission Control ends such an update when the next one is requested, and holds the same figure as `benchCommandAbandonedAfterMilliseconds`.
 */
export const abandonedAfterMilliseconds = 2 * 60 * 60 * 1000;

/** How the latest update of a harness stands, worded for the Benches pages. */
export interface HarnessUpdateStatus {
  label: string;
  /** What the update printed when it failed. Untrusted text from the bench. */
  detail: string | null;
  /** Whether the update is still pending or running, and not yet taken as abandoned. */
  unfinished: boolean;
}

/** The ids of the updates that are not a harness. They are asked for by the same request, and they run without waiting for an agent to finish. */
export type BenchUpdateActionId = 'bench-daemon' | 'claude-plugins';

/** What the harness version matrix offers beside one harness on one bench. */
export interface HarnessUpdateControl {
  /** Whether to offer the Update button: the bench may be updated, Dash can update this harness, Mission Control doesn't find it current and neither does the live version, and no update of it is unfinished. */
  canRequest: boolean;
  /** How the latest update went, or `null` when none was asked for. */
  update: HarnessUpdateStatus | null;
}

const viewPropsSchema = z.object({
  matrices: z
    .record(z.string(), z.custom<BenchHarnessMatrix>())
    .describe('What Mission Control sent for each bench, by bench id.'),
  now: z
    .date()
    .default(() => new Date())
    .describe('The time updates are measured against, fixed by tests.'),
});

/** The harness updates of each bench as the harness version matrix words them. */
export class BenchHarnessView {
  private readonly matrices: Readonly<Record<string, BenchHarnessMatrix>>;
  private readonly now: Date;

  constructor(props: z.input<typeof viewPropsSchema>) {
    const parsed = viewPropsSchema.parse(props);
    this.matrices = parsed.matrices;
    this.now = parsed.now;
  }

  /** The latest version of each harness that Mission Control knows it for. */
  get latestVersions() {
    return Object.fromEntries(
      Object.values(this.matrices).flatMap((matrix) =>
        matrix.harnesses.flatMap((harness) =>
          harness.latestVersion === null
            ? []
            : [[harness.id, harness.latestVersion] as const],
        ),
      ),
    );
  }

  /** Whether any update is still pending or running, so the page should look again soon. */
  get hasUnfinishedUpdate(): boolean {
    return Object.values(this.matrices).some(
      (matrix) =>
        matrix.harnesses.some((harness) =>
          this.unfinished(harness.latestCommand),
        ) ||
        matrix.actions.some((action) => this.unfinished(action.latestCommand)),
    );
  }

  /** What the bench page offers for an update action such as the daemon's: the button unless the bench may not be updated or a run is unfinished, and how the last run went. `null` when Mission Control didn't send the bench's updates. */
  action(props: {
    benchId: string;
    actionId: BenchUpdateActionId;
  }): HarnessUpdateControl | null {
    const matrix = this.matrices[props.benchId];
    if (matrix === undefined) return null;

    const command =
      matrix.actions.find(({ id }) => id === props.actionId)?.latestCommand ??
      null;
    return {
      canRequest: matrix.canUpdate && !this.unfinished(command),
      update:
        command === null
          ? null
          : this.isAbandoned(command)
            ? BenchHarnessView.unanswered()
            : BenchHarnessView.status({ command, waitsForAgents: false }),
    };
  }

  /** Whether Dash offers updates for this bench. A bench paired without the permission shows versions only. `null` when Mission Control didn't send the bench's harnesses. */
  canUpdate(benchId: string): boolean | null {
    return this.matrices[benchId]?.canUpdate ?? null;
  }

  /** `null` when Mission Control didn't send this harness for the bench. */
  control(props: {
    benchId: string;
    harnessId: string;
    status: HarnessCellStatus;
  }): HarnessUpdateControl | null {
    const matrix = this.matrices[props.benchId];
    const harness = matrix?.harnesses.find(({ id }) => id === props.harnessId);
    if (matrix === undefined || harness === undefined) return null;

    const command = harness.latestCommand;
    const abandoned = command !== null && this.isAbandoned(command);
    return {
      canRequest:
        matrix.canUpdate &&
        harness.updatable &&
        harness.behind !== false &&
        props.status !== 'current' &&
        props.status !== 'missing' &&
        !this.unfinished(command),
      update:
        command === null
          ? null
          : abandoned
            ? BenchHarnessView.unanswered()
            : BenchHarnessView.status({ command, waitsForAgents: true }),
    };
  }

  private unfinished(command: BenchCommandRecord | null): boolean {
    return (
      command !== null &&
      (command.status === 'pending' || command.status === 'running') &&
      !this.isAbandoned(command)
    );
  }

  private isAbandoned(command: BenchCommandRecord): boolean {
    return (
      (command.status === 'pending' || command.status === 'running') &&
      this.now.getTime() - Date.parse(command.requestedAt) >
        abandonedAfterMilliseconds
    );
  }

  private static unanswered(): HarnessUpdateStatus {
    return {
      label: 'The bench never answered the earlier update request',
      detail: null,
      unfinished: false,
    };
  }

  private static status(props: {
    command: BenchCommandRecord;
    waitsForAgents: boolean;
  }): HarnessUpdateStatus {
    const { command } = props;
    switch (command.status) {
      case 'pending':
        return {
          label: 'Update requested, waiting for the bench',
          detail: null,
          unfinished: true,
        };
      case 'running':
        return {
          label: props.waitsForAgents
            ? 'Updating, once agents using it finish'
            : 'Updating',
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
