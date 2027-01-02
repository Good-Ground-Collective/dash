import type { SiteAppCall } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import type { JiraAppInstall } from '#src/jira-app/contracts/jira-app-install.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import type {
  JiraAppInstallChange,
  JiraAppInstallRepository,
} from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import type { JiraAppAccountLookup } from '#src/jira-app/services/jira-app-account-lookup/jira-app-account-lookup.ts';
import { SealedJiraAppCallRecorder } from '#src/jira-app/services/jira-app-call-recorder/jira-app-call-recorder.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

const start = Date.now();

/** One install, held in memory. */
class OneInstall implements JiraAppInstallRepository {
  stored: JiraAppInstall | null = null;

  async find(): Promise<JiraAppInstall | null> {
    return this.stored;
  }

  async findForSite(): Promise<JiraAppInstall | null> {
    return this.stored;
  }

  async change<Next extends JiraAppInstall | null>(
    _installationId: string,
    change: JiraAppInstallChange<Next>,
  ): Promise<Next> {
    const next = change(this.stored);
    this.stored = next ?? this.stored;
    return next;
  }

  async saveAccount(props: { accountId: string }): Promise<void> {
    this.stored = this.stored && {
      ...this.stored,
      accountId: props.accountId,
    };
  }
}

/** Notes the login expiry of each lookup started, and fails the starts it is told to. */
class NotedLookup implements JiraAppAccountLookup {
  readonly started: Date[] = [];
  failing = false;

  async start(props: { loginExpiresAt: Date }): Promise<void> {
    if (this.failing) {
      throw new Error('The workflow could not be started');
    }
    this.started.push(props.loginExpiresAt);
  }
}

class Given {
  readonly installs = new OneInstall();
  readonly lookup = new NotedLookup();
  readonly recorder = new SealedJiraAppCallRecorder({
    installs: this.installs,
    rules: new JiraAppInstallRules({}),
    seal: new AesGcmJiraAppLoginSeal({ tokenSecret: 'a'.repeat(32) }),
    lookup: this.lookup,
  });

  static call(hours: number): SiteAppCall {
    return {
      installationId: 'install',
      cloudId: 'cloud',
      site: 'example.atlassian.net',
      baseUrl: 'https://example.atlassian.net',
      environment: 'PRODUCTION',
      appVersion: '1',
      issuedAt: new Date(start),
      login: {
        token: `login-${hours}`,
        expiresAt: new Date(start + hours * 3_600_000),
      },
    };
  }

  /** An install whose account Jira has named. */
  static async known(): Promise<Given> {
    const given = new Given();
    await given.recorder.record(Given.call(1));
    await given.installs.saveAccount({ accountId: 'app-account' });
    return given;
  }
}

describe('SealedJiraAppCallRecorder with a known account', () => {
  it('starts the lookup on a repeat of a call whose start failed', async () => {
    const { recorder, lookup } = await Given.known();
    lookup.failing = true;
    await expect(recorder.record(Given.call(2))).rejects.toThrow(
      'could not be started',
    );
    lookup.failing = false;

    await recorder.record(Given.call(2));

    expect(lookup.started).toEqual([
      Given.call(1).login?.expiresAt,
      Given.call(2).login?.expiresAt,
    ]);
  });

  it('starts no lookup for a call with an older login', async () => {
    const { recorder, lookup } = await Given.known();

    await recorder.record(Given.call(0.5));

    expect(lookup.started).toEqual([Given.call(1).login?.expiresAt]);
  });
});
