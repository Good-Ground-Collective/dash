import type {
  BenchCommandRecord,
  BenchHarnessMatrix,
} from '#lib/api/benches/harness-updates-contracts.ts';
import { BenchHarnessView } from '#lib/benches/harnesses/bench-harness-view.ts';
import type { HarnessCellStatus } from '#lib/benches/harnesses/harness-matrix.ts';

/** Harness matrices as Mission Control sends them, and the first row the view makes of one. */
export class HarnessMatrices {
  /** Two minutes after the commands below were requested. */
  static readonly NOW = new Date('2026-11-30T12:02:00.000Z');

  static command(overrides: Partial<BenchCommandRecord>): BenchCommandRecord {
    return {
      commandId: '4d2f3f9e-0000-4000-8000-000000000000',
      harnessId: 'claude-code',
      status: 'pending',
      requestedAt: '2026-11-30T12:00:00.000Z',
      completedAt: null,
      exitStatus: null,
      outputTail: null,
      versionAfter: null,
      ...overrides,
    };
  }

  static of(props: {
    canUpdate: boolean;
    latestCommand?: BenchCommandRecord | null;
    updatable?: boolean;
    latestVersion?: string | null;
    behind?: boolean | null;
    actions?: BenchHarnessMatrix['actions'];
  }): BenchHarnessMatrix {
    const latestVersion =
      props.latestVersion === undefined ? '2.2.0' : props.latestVersion;
    return {
      benchId: 'studio-mac',
      canUpdate: props.canUpdate,
      harnesses: [
        {
          id: 'claude-code',
          installedVersion: '2.1.0',
          latestVersion,
          behind:
            props.behind === undefined
              ? latestVersion === null
                ? null
                : true
              : props.behind,
          updatable: props.updatable ?? true,
          latestCommand: props.latestCommand ?? null,
        },
      ],
      actions: props.actions ?? [],
    };
  }

  static view(source: BenchHarnessMatrix, now: Date = HarnessMatrices.NOW) {
    return new BenchHarnessView({
      matrices: { [source.benchId]: source },
      now,
    });
  }

  /** The control beside Claude Code on Studio Mac, for an installed version that is `status`. */
  static firstRow(
    source: BenchHarnessMatrix,
    now: Date = HarnessMatrices.NOW,
    status: HarnessCellStatus = 'behind',
  ) {
    const control = HarnessMatrices.view(source, now).control({
      benchId: 'studio-mac',
      harnessId: 'claude-code',
      status,
    });
    if (control === null) {
      throw new TypeError('The matrix has no such harness');
    }
    return control;
  }

  /** The daemon update action's control on Studio Mac, after the run `command`. */
  static daemonAfter(command: BenchCommandRecord | null) {
    return HarnessMatrices.view(
      HarnessMatrices.of({
        canUpdate: true,
        actions: [{ id: 'bench-daemon', latestCommand: command }],
      }),
    ).action({ benchId: 'studio-mac', actionId: 'bench-daemon' });
  }
}
