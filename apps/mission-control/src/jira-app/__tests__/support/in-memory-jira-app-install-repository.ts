import type {
  SiteAppEnvironment,
  SitePermission,
} from '@dash/integrations-core';

import type { JiraAppInstall } from '#src/jira-app/contracts/jira-app-install.ts';
import type {
  JiraAppInstallChange,
  JiraAppInstallRepository,
} from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';

/** Installs in memory, found by site as the database finds them. */
export class InMemoryJiraAppInstallRepository implements JiraAppInstallRepository {
  readonly rows = new Map<string, JiraAppInstall>();

  async find(installationId: string): Promise<JiraAppInstall | null> {
    return this.rows.get(installationId) ?? null;
  }

  async change<Next extends JiraAppInstall | null>(
    installationId: string,
    change: JiraAppInstallChange<Next>,
  ): Promise<Next> {
    const next = change(this.rows.get(installationId) ?? null);
    if (next !== null) {
      this.rows.set(installationId, next);
    }
    return next;
  }

  async findForSite(props: {
    site: string;
    cloudId: string | null;
    environment: SiteAppEnvironment;
  }): Promise<JiraAppInstall | null> {
    const [found] = [...this.rows.values()]
      .filter(
        (row) =>
          row.site === props.site &&
          row.environment === props.environment &&
          (props.cloudId === null || row.cloudId === props.cloudId),
      )
      .sort(
        (left, right) =>
          Number(left.removedAt !== null) - Number(right.removedAt !== null) ||
          right.installedAt.getTime() - left.installedAt.getTime(),
      );
    return found ?? null;
  }

  async saveAccount(props: {
    installationId: string;
    accountId: string;
    checked?: { missingPermissions: SitePermission[]; checkedAt: Date };
  }): Promise<void> {
    const row = this.rows.get(props.installationId);
    if (row !== undefined) {
      this.rows.set(props.installationId, {
        ...row,
        accountId: props.accountId,
        ...props.checked,
      });
    }
  }
}
