import { z } from 'zod';
import { HarnessVersions } from '#lib/benches/harnesses/harness-versions.ts';
import type { BenchState } from '#lib/api/benches/bench-state-contracts.ts';

/** `current` is the latest version or newer, `behind` is older than the latest, `unknown` is installed with no latest to compare to or a version that can't be ordered, and `missing` is not installed. */
export type HarnessCellStatus = 'current' | 'behind' | 'unknown' | 'missing';

/** One harness on one bench. */
export interface HarnessCell {
  benchId: string;
  benchName: string;
  harnessId: string;
  /** `null` when the bench doesn't have the harness. */
  installedVersion: string | null;
  /** `null` when Dash doesn't know the latest version. */
  latestVersion: string | null;
  status: HarnessCellStatus;
}

/** One bench's harnesses, in the matrix's column order. */
export interface HarnessMatrixRow {
  benchId: string;
  benchName: string;
  /** False until the bench's daemon has reported its harnesses. */
  reported: boolean;
  cells: HarnessCell[];
}

const matrixPropsSchema = z.object({
  benches: z.custom<readonly BenchState[]>((value) => Array.isArray(value)),
  latestVersions: z
    .record(z.string(), z.string())
    .default({})
    .describe(
      'The latest version of each harness by id, for the harnesses Dash knows it for.',
    ),
});

/** The harnesses against the benches: what each bench has installed next to the latest version. */
export class HarnessMatrix {
  private readonly benches: readonly BenchState[];
  private readonly latestVersions: Readonly<Record<string, string>>;

  constructor(props: z.input<typeof matrixPropsSchema>) {
    const valid = matrixPropsSchema.parse(props);
    this.benches = valid.benches;
    this.latestVersions = valid.latestVersions;
  }

  /** Every harness any bench has, or has a latest version for, by id. */
  get harnesses(): string[] {
    const ids = new Set(Object.keys(this.latestVersions));
    for (const bench of this.benches) {
      for (const harness of bench.harnesses?.harnesses ?? []) {
        ids.add(harness.id);
      }
    }
    return [...ids].toSorted((left, right) => left.localeCompare(right));
  }

  /** A line that changes when any bench reports a different version of any harness, and not otherwise. */
  get installedVersions(): string {
    return this.benches
      .flatMap((bench) =>
        (bench.harnesses?.harnesses ?? []).map(
          (harness) => `${bench.benchId}/${harness.id}@${harness.version}`,
        ),
      )
      .toSorted()
      .join(' ');
  }

  get rows(): HarnessMatrixRow[] {
    const harnesses = this.harnesses;
    return this.benches.map((bench) => ({
      benchId: bench.benchId,
      benchName: bench.name,
      reported: bench.harnesses !== null,
      cells: harnesses.map((harnessId) => this.cell({ bench, harnessId })),
    }));
  }

  private cell(props: { bench: BenchState; harnessId: string }): HarnessCell {
    const { bench, harnessId } = props;
    const installedVersion =
      bench.harnesses?.harnesses.find((harness) => harness.id === harnessId)
        ?.version ?? null;
    const latestVersion = this.latestVersions[harnessId] ?? null;

    return {
      benchId: bench.benchId,
      benchName: bench.name,
      harnessId,
      installedVersion,
      latestVersion,
      status: HarnessMatrix.status({ installedVersion, latestVersion }),
    };
  }

  private static status(props: {
    installedVersion: string | null;
    latestVersion: string | null;
  }): HarnessCellStatus {
    if (props.installedVersion === null) return 'missing';
    if (props.latestVersion === null) return 'unknown';
    const behind = HarnessVersions.isBehind({
      installed: props.installedVersion,
      latest: props.latestVersion,
    });
    if (behind === null) {
      return props.installedVersion === props.latestVersion
        ? 'current'
        : 'unknown';
    }
    return behind ? 'behind' : 'current';
  }
}
