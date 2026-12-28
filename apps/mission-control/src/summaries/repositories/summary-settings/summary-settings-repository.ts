import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { userSummarySettingTable } from '#src/summaries/repositories/summary-settings/summary-settings-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface SummarySettingsRepository {
  /** Whether the person turned session summaries on. Off for a person who never chose. */
  enabled(props: { userId: string }): Promise<boolean>;
  /** Stores the person's choice, replacing the one before. */
  setEnabled(props: { userId: string; enabled: boolean }): Promise<void>;
}

export class DrizzleSummarySettingsRepository implements SummarySettingsRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async enabled(props: { userId: string }): Promise<boolean> {
    const [row] = await this.database.system
      .select({ enabled: userSummarySettingTable.enabled })
      .from(userSummarySettingTable)
      .where(eq(userSummarySettingTable.userId, props.userId));
    return row?.enabled ?? false;
  }

  async setEnabled(props: { userId: string; enabled: boolean }): Promise<void> {
    await this.database.system
      .insert(userSummarySettingTable)
      .values({ userId: props.userId, enabled: props.enabled })
      .onConflictDoUpdate({
        target: userSummarySettingTable.userId,
        set: { enabled: props.enabled, updatedAt: sql`now()` },
      });
  }
}
