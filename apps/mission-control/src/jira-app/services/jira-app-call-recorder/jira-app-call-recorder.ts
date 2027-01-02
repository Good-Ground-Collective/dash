import type { SiteAppCall } from '@dash/integrations-core';
import { z } from 'zod';

import type { SealedJiraAppLogin } from '#src/jira-app/contracts/jira-app-install.ts';
import type { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import type { JiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import type { JiraAppAccountLookup } from '#src/jira-app/services/jira-app-account-lookup/jira-app-account-lookup.ts';
import type { JiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

/** Records the Dash app's verified calls in its installs. Recording a call again is safe. */
export interface JiraAppCallRecorder {
  /**
   * Applies a call to the install it names. Jira is asked for the app's account when the
   * account is unknown, or the call's login expires when the stored one does.
   */
  record(call: SiteAppCall): Promise<void>;
  /** Marks the install removed. An install never seen stays unseen. */
  recordUninstall(call: SiteAppCall): Promise<void>;
}

const jiraAppCallRecorderPropsSchema = z.object({
  installs: z.custom<JiraAppInstallRepository>(),
  rules: z.custom<JiraAppInstallRules>(),
  seal: z.custom<JiraAppLoginSeal>(),
  lookup: z.custom<JiraAppAccountLookup>(),
});

export class SealedJiraAppCallRecorder implements JiraAppCallRecorder {
  private readonly props: z.output<typeof jiraAppCallRecorderPropsSchema>;

  constructor(props: z.input<typeof jiraAppCallRecorderPropsSchema>) {
    this.props = jiraAppCallRecorderPropsSchema.parse(props);
  }

  async record(call: SiteAppCall): Promise<void> {
    const { installs, rules, lookup } = this.props;
    const login = this.sealed(call);

    const install = await installs.change(call.installationId, (stored) =>
      rules.afterCall(stored, { ...call, login }),
    );

    const { sealedLogin, loginExpiresAt, accountId } = install;
    if (
      sealedLogin !== null &&
      loginExpiresAt !== null &&
      (loginExpiresAt.getTime() === login?.expiresAt.getTime() ||
        accountId === null)
    ) {
      await lookup.start({
        installationId: install.installationId,
        installedAt: install.installedAt,
        loginExpiresAt,
      });
    }
  }

  async recordUninstall(call: SiteAppCall): Promise<void> {
    const { installs, rules } = this.props;
    await installs.change(call.installationId, (stored) =>
      rules.afterUninstall(stored, call.issuedAt),
    );
  }

  private sealed(call: SiteAppCall): SealedJiraAppLogin | null {
    if (call.login === null) {
      return null;
    }
    return {
      sealed: this.props.seal.seal({
        installationId: call.installationId,
        login: call.login.token,
      }),
      expiresAt: call.login.expiresAt,
    };
  }
}
