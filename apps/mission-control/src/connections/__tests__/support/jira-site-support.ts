import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  followableWorkCapability,
  type FollowableWorkSearch,
  type InspectedSiteAccount,
  type Integration,
  SiteCredentialsRejectedError,
  type SiteCredentialInspector,
  siteCredentialCapability,
  siteWebhookAdministrationCapability,
  siteWebhooksCapability,
} from '@dash/integrations-core';

import { FakeSiteWebhookAdministration } from '#src/connections/__tests__/support/jira-webhooks/fake-site-webhook-administration.ts';
import { FakeSiteWebhooks } from '#src/connections/__tests__/support/jira-webhooks/jira-webhook-support.ts';
import type {
  JiraSiteRepository,
  StoredJiraSite,
} from '#src/connections/repositories/jira-sites/jira-site-repository.ts';

/** A token no real site issued. */
export const fakeJiraToken = 'synthetic-token-abcd';
export const fakeJiraSite = 'example-synthetic.atlassian.net';
export const fakeJiraEmail = 'dev@example.com';

export const fakeJiraAccount: InspectedSiteAccount = {
  site: fakeJiraSite,
  accountId: 'synthetic-account-1',
  accountName: 'Dev Example',
};

interface RowHolder {
  workspaceId: string;
}

/** Sites in memory, with the same rules as the database: one row for each workspace, person, site and email, and a workspace removes only its own. */
export class InMemoryJiraSiteRepository implements JiraSiteRepository {
  readonly rows = new Map<string, StoredJiraSite & RowHolder>();

  async save(props: {
    connectionId: string;
    connectedBy: string;
    workspaceId: string;
    site: string;
    email: string;
    accountId: string;
    accountName: string;
    sealedToken: string;
    lastFour: string;
  }): Promise<StoredJiraSite | null> {
    const duplicate = [...this.rows.values()].some(
      (row) =>
        row.workspaceId === props.workspaceId &&
        row.connectedBy === props.connectedBy &&
        row.site === props.site &&
        row.email === props.email,
    );
    if (duplicate) {
      return null;
    }
    const now = new Date().toISOString();
    const stored: StoredJiraSite = {
      connectionId: props.connectionId,
      connectedBy: props.connectedBy,
      site: props.site,
      email: props.email,
      accountName: props.accountName,
      sealedToken: props.sealedToken,
      lastFour: props.lastFour,
      checkedAt: now,
      connectedAt: now,
    };
    this.rows.set(props.connectionId, {
      ...stored,
      workspaceId: props.workspaceId,
    });
    return stored;
  }

  async list(props: { workspaceId: string }): Promise<StoredJiraSite[]> {
    return [...this.rows.values()]
      .filter((row) => row.workspaceId === props.workspaceId)
      .sort(
        (left, right) =>
          left.site.localeCompare(right.site) ||
          left.email.localeCompare(right.email) ||
          left.connectedAt.localeCompare(right.connectedAt) ||
          left.connectionId.localeCompare(right.connectionId),
      );
  }

  async find(props: { connectionId: string }): Promise<StoredJiraSite | null> {
    return this.rows.get(props.connectionId) ?? null;
  }

  async remove(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean> {
    return this.rows.get(props.connectionId)?.workspaceId === props.workspaceId
      ? this.rows.delete(props.connectionId)
      : false;
  }
}

/** Answers each token as `accounts` or `failures` says; a token it knows nothing about is rejected, as a site rejects an unknown one. */
export class FakeSiteCredentialInspector implements SiteCredentialInspector {
  readonly accounts = new Map<string, InspectedSiteAccount>([
    [fakeJiraToken, fakeJiraAccount],
  ]);
  readonly failures = new Map<string, Error>();
  readonly inspected: { site: string; email: string; token: string }[] = [];

  async inspect(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<InspectedSiteAccount> {
    this.inspected.push(props);
    const failure = this.failures.get(props.token);
    if (failure !== undefined) {
      throw failure;
    }
    const account = this.accounts.get(props.token);
    if (account === undefined) {
      throw new SiteCredentialsRejectedError({
        provider: 'jira',
        site: props.site,
      });
    }
    return account;
  }
}

/** Offers the fake inspector as the `jira` provider, so routes sit where Jira's will. */
export class FakeJiraIntegration implements Integration {
  readonly id = 'jira';
  readonly provider = 'jira';
  private readonly capabilities: Capabilities;

  constructor(props: {
    inspector: FakeSiteCredentialInspector;
    finder?: FollowableWorkSearch;
    administration?: FakeSiteWebhookAdministration;
  }) {
    const capabilities = CapabilitySet.empty()
      .with(siteCredentialCapability, props.inspector)
      .with(siteWebhooksCapability, new FakeSiteWebhooks())
      .with(
        siteWebhookAdministrationCapability,
        props.administration ?? new FakeSiteWebhookAdministration(),
      );
    this.capabilities =
      props.finder === undefined
        ? capabilities
        : capabilities.with(followableWorkCapability, props.finder);
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}
