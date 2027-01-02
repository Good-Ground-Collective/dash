import type {
  SiteAppEnvironment,
  SitePermission,
} from '@dash/integrations-core';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { JiraAppInstall } from '#src/jira-app/contracts/jira-app-install.ts';
import { jiraAppInstallTable } from '#src/jira-app/repositories/jira-app-installs/jira-app-installs-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/** What an install should become, given what is stored. */
export type JiraAppInstallChange<Next extends JiraAppInstall | null> = (
  stored: JiraAppInstall | null,
) => Next;

export interface JiraAppInstallRepository {
  find(installationId: string): Promise<JiraAppInstall | null>;
  /**
   * Applies `change` to the install while its row is locked, and stores what it answers
   * unless that is null or the stored install itself. `change` may be asked twice, when
   * another first call for the install wins the insert.
   */
  change<Next extends JiraAppInstall | null>(
    installationId: string,
    change: JiraAppInstallChange<Next>,
  ): Promise<Next>;
  /**
   * The site's install in one environment, with that cloud id unless null: the newest of
   * those in use, else the newest removed one.
   */
  findForSite(props: {
    site: string;
    cloudId: string | null;
    environment: SiteAppEnvironment;
  }): Promise<JiraAppInstall | null>;
  /** Keeps the app's account, and what its check learned when there is an answer. */
  saveAccount(props: {
    installationId: string;
    accountId: string;
    checked?: { missingPermissions: SitePermission[]; checkedAt: Date };
  }): Promise<void>;
}

const jiraAppInstallRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleJiraAppInstallRepository implements JiraAppInstallRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof jiraAppInstallRepositoryPropsSchema>) {
    this.database = jiraAppInstallRepositoryPropsSchema.parse(props).database;
  }

  async find(installationId: string): Promise<JiraAppInstall | null> {
    const [found] = await this.database.system
      .select()
      .from(jiraAppInstallTable)
      .where(eq(jiraAppInstallTable.installationId, installationId));
    return found ?? null;
  }

  async change<Next extends JiraAppInstall | null>(
    installationId: string,
    change: JiraAppInstallChange<Next>,
  ): Promise<Next> {
    return this.database.system.transaction((tx) =>
      this.changeWithin(tx, installationId, change),
    );
  }

  async findForSite(props: {
    site: string;
    cloudId: string | null;
    environment: SiteAppEnvironment;
  }): Promise<JiraAppInstall | null> {
    const { site, cloudId, environment } = props;
    const [found] = await this.database.system
      .select()
      .from(jiraAppInstallTable)
      .where(
        and(
          eq(jiraAppInstallTable.site, site),
          eq(jiraAppInstallTable.environment, environment),
          cloudId === null
            ? undefined
            : eq(jiraAppInstallTable.cloudId, cloudId),
        ),
      )
      .orderBy(
        sql`${jiraAppInstallTable.removedAt} IS NOT NULL`,
        desc(jiraAppInstallTable.installedAt),
      )
      .limit(1);
    return found ?? null;
  }

  async saveAccount(props: {
    installationId: string;
    accountId: string;
    checked?: { missingPermissions: SitePermission[]; checkedAt: Date };
  }): Promise<void> {
    await this.database.system
      .update(jiraAppInstallTable)
      .set({ accountId: props.accountId, ...props.checked })
      .where(eq(jiraAppInstallTable.installationId, props.installationId));
  }

  private async changeWithin<Next extends JiraAppInstall | null>(
    tx: Transaction,
    installationId: string,
    change: JiraAppInstallChange<Next>,
  ): Promise<Next> {
    const [stored] = await tx
      .select()
      .from(jiraAppInstallTable)
      .where(eq(jiraAppInstallTable.installationId, installationId))
      .for('update');

    const next = change(stored ?? null);
    if (next === null || next === stored) {
      return next;
    }
    if (stored !== undefined) {
      await tx
        .update(jiraAppInstallTable)
        .set(next)
        .where(eq(jiraAppInstallTable.installationId, installationId));
      return next;
    }

    const inserted = await tx
      .insert(jiraAppInstallTable)
      .values(next)
      .onConflictDoNothing()
      .returning();
    return inserted.length > 0
      ? next
      : this.changeWithin(tx, installationId, change);
  }
}
