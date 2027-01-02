import type { JiraServiceAccountRefusal } from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import type {
  JiraServiceAccountCheck,
  JiraServiceAccountKey,
  JiraServiceAccountRepository,
  NewJiraServiceAccount,
  StoredJiraServiceAccount,
} from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';

/** Service accounts in memory, one for each workspace and site, as the database keeps them. */
export class InMemoryJiraServiceAccountRepository implements JiraServiceAccountRepository {
  readonly rows = new Map<string, StoredJiraServiceAccount>();

  async find(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraServiceAccount | null> {
    const row = this.rows.get(InMemoryJiraServiceAccountRepository.at(props));
    return row === undefined ? null : { ...row };
  }

  async replace(account: NewJiraServiceAccount): Promise<void> {
    this.rows.set(InMemoryJiraServiceAccountRepository.at(account), {
      ...account,
      broken: null,
      createdAt: new Date(),
    });
  }

  async keepLogin(
    props: JiraServiceAccountKey & {
      sealedAccessToken: string;
      accessTokenExpiresAt: Date;
      checked?: JiraServiceAccountCheck;
    },
  ): Promise<boolean> {
    const row = this.named(props);
    if (row === undefined) {
      return false;
    }
    Object.assign(row, props.checked, {
      sealedAccessToken: props.sealedAccessToken,
      accessTokenExpiresAt: props.accessTokenExpiresAt,
    });
    if (props.checked !== undefined) {
      row.broken = null;
    }
    return true;
  }

  async markBroken(
    props: JiraServiceAccountKey & {
      reason: JiraServiceAccountRefusal;
      at: Date;
    },
  ): Promise<boolean> {
    const row = this.named(props);
    if (row === undefined) {
      return false;
    }
    row.broken = { since: row.broken?.since ?? props.at, reason: props.reason };
    return true;
  }

  async remove(props: { workspaceId: string; site: string }): Promise<boolean> {
    return this.rows.delete(InMemoryJiraServiceAccountRepository.at(props));
  }

  private named(
    props: JiraServiceAccountKey,
  ): StoredJiraServiceAccount | undefined {
    return [...this.rows.values()].find(
      (row) => row.id === props.id && row.workspaceId === props.workspaceId,
    );
  }

  private static at(props: { workspaceId: string; site: string }): string {
    return `${props.workspaceId} ${props.site}`;
  }
}
