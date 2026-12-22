import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { z } from 'zod';

import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import { agentProfileBenchTable } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-benches-table.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleAgentProfileBenchRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A bench an agent profile may run on. */
export interface AssignedBench {
  benchId: string;
  benchName: string;
  isDefault: boolean;
}

/** The whole set of benches one of a person's profiles is to run on. */
export interface BenchReplacement {
  ownerUserId: string;
  agentProfileId: string;
  benchIds: readonly string[];
  /** One of `benchIds`, or `null` when there are none. */
  defaultBenchId: string | null;
}

export interface AgentProfileBenchRepository {
  /** Replaces the profile's benches all together, or changes nothing. Throws `AgentProfileNotFoundError` for a profile that is not the owner's, and `BenchNotFoundError` for a bench that is not. */
  replace(replacement: BenchReplacement): Promise<void>;
  /** Each profile's benches, ordered by name, by profile id. A profile with none has no entry. */
  listFor(props: {
    agentProfileIds: readonly string[];
  }): Promise<Map<string, AssignedBench[]>>;
}

type Transaction = Parameters<Parameters<Database['orm']['transaction']>[0]>[0];

export class DrizzleAgentProfileBenchRepository implements AgentProfileBenchRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleAgentProfileBenchRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleAgentProfileBenchRepositoryPropsSchema.parse(props).database;
  }

  async replace(replacement: BenchReplacement): Promise<void> {
    const { agentProfileId, benchIds, defaultBenchId } = replacement;
    await this.database.orm.transaction(async (transaction) => {
      await this.lockProfile(transaction, replacement);
      await this.lockOwnedBenches(transaction, replacement);

      await transaction
        .delete(agentProfileBenchTable)
        .where(eq(agentProfileBenchTable.agentProfileId, agentProfileId));
      if (benchIds.length > 0) {
        await transaction.insert(agentProfileBenchTable).values(
          benchIds.map((benchId) => ({
            agentProfileId,
            benchId,
            isDefault: benchId === defaultBenchId,
          })),
        );
      }
    });
  }

  async listFor(props: {
    agentProfileIds: readonly string[];
  }): Promise<Map<string, AssignedBench[]>> {
    const rows = await this.database.orm
      .select({
        agentProfileId: agentProfileBenchTable.agentProfileId,
        benchId: agentProfileBenchTable.benchId,
        benchName: userTable.name,
        isDefault: agentProfileBenchTable.isDefault,
      })
      .from(agentProfileBenchTable)
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, agentProfileBenchTable.benchId),
      )
      .innerJoin(userTable, eq(userTable.id, serviceProfileTable.principalId))
      .where(
        and(
          inArray(agentProfileBenchTable.agentProfileId, [
            ...props.agentProfileIds,
          ]),
          isNotNull(serviceProfileTable.benchId),
        ),
      )
      .orderBy(asc(userTable.name), asc(agentProfileBenchTable.benchId));

    const benches = new Map<string, AssignedBench[]>();
    for (const { agentProfileId, ...bench } of rows) {
      benches.set(agentProfileId, [
        ...(benches.get(agentProfileId) ?? []),
        bench,
      ]);
    }
    return benches;
  }

  /** Holds the profile's row to the end of the transaction, so two replacements of its benches run one after the other. */
  private async lockProfile(
    transaction: Transaction,
    replacement: BenchReplacement,
  ): Promise<void> {
    const [profile] = await transaction
      .select({ id: agentProfileTable.id })
      .from(agentProfileTable)
      .where(
        and(
          eq(agentProfileTable.id, replacement.agentProfileId),
          eq(agentProfileTable.ownerUserId, replacement.ownerUserId),
        ),
      )
      .for('update');
    if (profile === undefined) {
      throw new AgentProfileNotFoundError(replacement);
    }
  }

  /** Holds each bench's service account to the end of the transaction, so none is removed before its row is written. */
  private async lockOwnedBenches(
    transaction: Transaction,
    replacement: BenchReplacement,
  ): Promise<void> {
    const rows = await transaction
      .select({ id: serviceProfileTable.principalId })
      .from(serviceProfileTable)
      .where(
        and(
          inArray(serviceProfileTable.principalId, [...replacement.benchIds]),
          eq(serviceProfileTable.ownerUserId, replacement.ownerUserId),
          isNotNull(serviceProfileTable.benchId),
        ),
      )
      .for('key share');

    const owned = new Set(rows.map(({ id }) => id));
    const unowned = replacement.benchIds.find((benchId) => !owned.has(benchId));
    if (unowned !== undefined) {
      throw new BenchNotFoundError({ benchId: unowned });
    }
  }
}
