import { storedCharacterHueSchema } from '#src/auth/definitions/character-hues/character-hues.ts';
import type {
  BenchHarnessesPayload,
  BenchInfoPayload,
  BenchProcessesPayload,
  BenchState,
} from '#src/benches/contracts/bench-state.ts';
import { BenchStateNotRecordedError } from '#src/benches/errors.ts';

/** A service account joined with the state it reported, as `select` answers it. */
export interface BenchStateRow {
  benchId: string | null;
  name: string;
  hue: string;
  info: BenchInfoPayload | null;
  processes: BenchProcessesPayload | null;
  harnesses: BenchHarnessesPayload | null;
  lastReportedAt: Date | null;
}

/** Bench state as the joined rows hold it, and back. */
export class BenchStateRows {
  static state(row: BenchStateRow): BenchState {
    if (row.benchId === null) {
      throw new BenchStateNotRecordedError();
    }
    return {
      benchId: row.benchId,
      name: row.name,
      hue: storedCharacterHueSchema.parse(row.hue),
      info: row.info,
      processes: row.processes,
      harnesses: row.harnesses,
      lastReportedAt: row.lastReportedAt?.toISOString() ?? null,
    };
  }
}
