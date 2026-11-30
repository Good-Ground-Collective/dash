import type { BenchOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import type { BenchConfigOverrides } from '#src/benches/contracts/bench-config.ts';
import type {
  BenchConfigRecord,
  BenchConfigRepository,
} from '#src/benches/repositories/bench-configs/bench-config-repository.ts';

/** Bench configs in memory, counting the writes so a test can tell a poll that changed nothing from one that wrote. */
export class InMemoryBenchConfigs implements BenchConfigRepository {
  readonly records = new Map<string, BenchConfigRecord>();
  osWrites = 0;

  async findAll(props: {
    principalIds: readonly string[];
  }): Promise<BenchConfigRecord[]> {
    return props.principalIds.flatMap((id) => this.records.get(id) ?? []);
  }

  async recordOs(props: {
    principalId: string;
    os: BenchOperatingSystem;
  }): Promise<void> {
    const kept = this.records.get(props.principalId);
    if (kept?.os === props.os) {
      return;
    }
    this.osWrites += 1;
    this.records.set(props.principalId, {
      principalId: props.principalId,
      overrides: kept?.overrides ?? {
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      os: props.os,
    });
  }

  async saveOverrides(props: {
    principalId: string;
    overrides: BenchConfigOverrides;
  }): Promise<void> {
    this.records.set(props.principalId, {
      principalId: props.principalId,
      os: this.records.get(props.principalId)?.os ?? null,
      overrides: props.overrides,
    });
  }
}
