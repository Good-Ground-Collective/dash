import type { PersonName } from '#src/auth/contracts/person-name.ts';
import type { PersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import type { JiraRequesterAccounts } from '#src/connections/repositories/jira-requester-accounts/jira-requester-accounts.ts';

/** People's names and the Jira accounts of their own connections, in memory. */
export class InMemoryJiraPeople implements JiraRequesterAccounts, PersonNames {
  /** Names by user id. */
  readonly names = new Map<string, string>();
  private readonly accounts = new Map<string, string>();

  connect(props: {
    workspaceId: string;
    userId: string;
    site: string;
    accountId: string;
  }): void {
    this.accounts.set(InMemoryJiraPeople.keyOf(props), props.accountId);
  }

  async accountIdOf(props: {
    workspaceId: string;
    userId: string;
    site: string;
  }): Promise<string | null> {
    return this.accounts.get(InMemoryJiraPeople.keyOf(props)) ?? null;
  }

  async named(userIds: readonly string[]): Promise<Map<string, PersonName>> {
    return new Map(
      userIds.flatMap((userId) => {
        const name = this.names.get(userId);
        return name === undefined ? [] : [[userId, { userId, name }]];
      }),
    );
  }

  private static keyOf(props: {
    workspaceId: string;
    userId: string;
    site: string;
  }): string {
    return [props.workspaceId, props.userId, props.site].join(' ');
  }
}
