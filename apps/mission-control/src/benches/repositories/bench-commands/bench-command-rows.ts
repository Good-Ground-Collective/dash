import type { BenchCommandRecord } from '#src/benches/contracts/bench-command.ts';
import type { benchCommandTable } from '#src/benches/repositories/bench-commands/bench-commands-table.ts';

type BenchCommandRow = typeof benchCommandTable.$inferSelect;

/** A harness update as the table holds it, and back. */
export class BenchCommandRows {
  static record(row: BenchCommandRow): BenchCommandRecord {
    return {
      commandId: row.id,
      harnessId: row.harnessId,
      status: row.status,
      requestedAt: row.requestedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
      exitStatus: row.exitStatus,
      outputTail: row.outputTail,
      versionAfter: row.versionAfter,
    };
  }
}
