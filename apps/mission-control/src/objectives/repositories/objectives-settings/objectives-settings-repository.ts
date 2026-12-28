import { eq, sql } from 'drizzle-orm';

import {
  type ObjectivesFilter,
  objectivesFilterReading,
} from '#src/objectives/contracts/objectives-settings.ts';
import { userObjectivesSettingTable } from '#src/objectives/repositories/objectives-settings/objectives-settings-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

export interface ObjectivesSettingsRepository {
  /** The filter the person last chose on /objectives. The default filter for a person who never chose. */
  filter(props: { userId: string }): Promise<ObjectivesFilter>;
  /** Stores the person's filter, replacing the one before. */
  setFilter(props: { userId: string; filter: ObjectivesFilter }): Promise<void>;
}

export class DrizzleObjectivesSettingsRepository implements ObjectivesSettingsRepository {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async filter(props: { userId: string }): Promise<ObjectivesFilter> {
    const [row] = await this.database.system
      .select({
        show: userObjectivesSettingTable.show,
        priority: userObjectivesSettingTable.priority,
        due: userObjectivesSettingTable.due,
        source: userObjectivesSettingTable.source,
      })
      .from(userObjectivesSettingTable)
      .where(eq(userObjectivesSettingTable.userId, props.userId));
    return objectivesFilterReading.parse(row ?? {});
  }

  async setFilter(props: {
    userId: string;
    filter: ObjectivesFilter;
  }): Promise<void> {
    await this.database.system
      .insert(userObjectivesSettingTable)
      .values({ userId: props.userId, ...props.filter })
      .onConflictDoUpdate({
        target: userObjectivesSettingTable.userId,
        set: { ...props.filter, updatedAt: sql`now()` },
      });
  }
}
