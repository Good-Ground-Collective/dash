import type { SiteAppCall } from '@dash/integrations-core';
import { z } from 'zod';

import type { SealedJiraAppLogin } from '#src/jira-app/contracts/jira-app-install.ts';
import type { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import type { JiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import type { JiraAppAccountLookup } from '#src/jira-app/services/jira-app-account-lookup/jira-app-account-lookup.ts';
import type { JiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

/** The installs of the Dash app, as its verified calls report them. Each is safe to repeat. */
export interface JiraAppInstalls {
  /** Applies a call to the install it names, and has Jira asked for the app's account when the login is new or the account unknown. */
  received(call: SiteAppCall): Promise<void>;
  /** Marks the install removed. An install never seen stays unseen. */
  uninstalled(call: SiteAppCall): Promise<void>;
}

const jiraAppInstallsPropsSchema = z.object({
  installs: z.custom<JiraAppInstallRepository>(),
  rules: z.custom<JiraAppInstallRules>(),
  seal: z.custom<JiraAppLoginSeal>(),
  lookup: z.custom<JiraAppAccountLookup>(),
});

export class SealedJiraAppInstalls implements JiraAppInstalls {
  private readonly props: z.output<typeof jiraAppInstallsPropsSchema>;

  constructor(props: z.input<typeof jiraAppInstallsPropsSchema>) {
    this.props = jiraAppInstallsPropsSchema.parse(props);
  }

  async received(call: SiteAppCall): Promise<void> {
    const { installs, rules, lookup } = this.props;
    const login = this.sealed(call);

    const install = await installs.change(call.installationId, (stored) =>
      rules.called(stored, { ...call, login }),
    );

    const { sealedLogin, loginExpiresAt, accountId } = install;
    if (
      sealedLogin !== null &&
      loginExpiresAt !== null &&
      (sealedLogin === login?.sealed || accountId === null)
    ) {
      await lookup.start({
        installationId: install.installationId,
        installedAt: install.installedAt,
        loginExpiresAt,
      });
    }
  }

  async uninstalled(call: SiteAppCall): Promise<void> {
    const { installs, rules } = this.props;
    await installs.change(call.installationId, (stored) =>
      rules.uninstalled(stored, call.issuedAt),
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
