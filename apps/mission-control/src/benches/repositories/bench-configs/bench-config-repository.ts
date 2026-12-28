import { inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { BenchConfigOverrides } from '#src/benches/contracts/bench-config.ts';
import type { BenchOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import { benchConfigTable } from '#src/benches/repositories/bench-configs/bench-configs-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleBenchConfigRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A bench's stored config: the OS it last reported and what it changes from the defaults. */
export interface BenchConfigRecord {
  principalId: string;
  os: BenchOperatingSystem | null;
  overrides: BenchConfigOverrides;
}

export interface BenchConfigRepository {
  /** The stored configs of the listed bench accounts. A bench with no row is absent, and has the defaults. */
  findAll(props: {
    workspaceId: string;
    principalIds: readonly string[];
  }): Promise<BenchConfigRecord[]>;
  /** Keeps `os` as the bench's last reported system, and writes only when it differs from what is kept. */
  recordOs(props: {
    workspaceId: string;
    principalId: string;
    os: BenchOperatingSystem;
  }): Promise<void>;
  /** Replaces the bench's overrides, leaving its last reported OS alone. */
  saveOverrides(props: {
    workspaceId: string;
    principalId: string;
    overrides: BenchConfigOverrides;
  }): Promise<void>;
}

export class DrizzleBenchConfigRepository implements BenchConfigRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleBenchConfigRepositoryPropsSchema>) {
    this.database =
      drizzleBenchConfigRepositoryPropsSchema.parse(props).database;
  }

  async findAll(props: {
    workspaceId: string;
    principalIds: readonly string[];
  }): Promise<BenchConfigRecord[]> {
    if (props.principalIds.length === 0) {
      return [];
    }

    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(benchConfigTable)
        .where(inArray(benchConfigTable.principalId, [...props.principalIds])),
    );
    return rows.map((row) => ({
      principalId: row.principalId,
      os: row.os,
      overrides: {
        added: row.watchAdded,
        removed: row.watchRemoved,
        samplingIntervalSeconds: row.samplingIntervalSeconds,
      },
    }));
  }

  async recordOs(props: {
    workspaceId: string;
    principalId: string;
    os: BenchOperatingSystem;
  }): Promise<void> {
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(benchConfigTable)
        .values({ principalId: props.principalId, os: props.os })
        .onConflictDoUpdate({
          target: benchConfigTable.principalId,
          set: { os: props.os, updatedAt: sql`now()` },
          setWhere: sql`${benchConfigTable.os} is distinct from ${props.os}`,
        }),
    );
  }

  async saveOverrides(props: {
    workspaceId: string;
    principalId: string;
    overrides: BenchConfigOverrides;
  }): Promise<void> {
    const values = {
      watchAdded: props.overrides.added,
      watchRemoved: props.overrides.removed,
      samplingIntervalSeconds: props.overrides.samplingIntervalSeconds,
    };
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(benchConfigTable)
        .values({ principalId: props.principalId, ...values })
        .onConflictDoUpdate({
          target: benchConfigTable.principalId,
          set: { ...values, updatedAt: sql`now()` },
        }),
    );
  }
}
