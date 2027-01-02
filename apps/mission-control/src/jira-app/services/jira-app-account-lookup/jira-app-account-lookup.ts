import {
  SiteAccessDeniedError,
  type SiteCredentialInspector,
  SiteCredentialsRejectedError,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { JiraAppInstall } from '#src/jira-app/contracts/jira-app-install.ts';
import type { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { JiraAppAccountLookupNotRegisteredError } from '#src/jira-app/errors.ts';
import type { JiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import type { JiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

/** How one ask ended. `settling` is a refusal too soon after the install to count. */
type AccountAnswer =
  'saved' | 'noLogin' | 'refused' | 'settling' | 'unanswered';

/** Asks Jira which account the app acts as, away from the call that brought the login. */
export interface JiraAppAccountLookup {
  /** Asks once for each install and login, however often it is started for them. */
  start(props: {
    installationId: string;
    installedAt: Date;
    loginExpiresAt: Date;
  }): Promise<void>;
}

const jiraAppAccountLookupPropsSchema = z.object({
  installs: z.custom<JiraAppInstallRepository>(),
  inspector: z.custom<SiteCredentialInspector>(),
  seal: z.custom<JiraAppLoginSeal>(),
  rules: z.custom<JiraAppInstallRules>(),
});

type LookupWorkflow = (installationId: string) => Promise<void>;

/**
 * One DBOS workflow for each install and login. Its input is the installation id, and the
 * login is opened only inside a step. A login refused while the install is settling is asked
 * about once more after the settling time, and a refusal after that removes the install. A
 * site that is not found or gives no usable answer leaves the install as it is; the next login
 * is asked about again. The inspector's errors can carry a cause, so only their name is logged
 * and none of them leaves the step.
 */
export class DbosJiraAppAccountLookup
  implements JiraAppAccountLookup, WorkflowModule
{
  private readonly props: z.output<typeof jiraAppAccountLookupPropsSchema>;
  private registered: LookupWorkflow | null = null;

  constructor(props: z.input<typeof jiraAppAccountLookupPropsSchema>) {
    this.props = jiraAppAccountLookupPropsSchema.parse(props);
  }

  registerWorkflows(): void {
    this.registered = DBOS.registerWorkflow(
      async (installationId: string) => this.lookUp(installationId),
      { name: 'jiraAppAccountLookup', inputSchema: z.tuple([z.string()]) },
    );
  }

  /** The workflows run on no queue and no schedule, so launching DBOS is all they need. */
  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new JiraAppAccountLookupNotRegisteredError();
    }
  }

  async start(props: {
    installationId: string;
    installedAt: Date;
    loginExpiresAt: Date;
  }): Promise<void> {
    if (this.registered === null) {
      throw new JiraAppAccountLookupNotRegisteredError();
    }
    const { installationId, installedAt, loginExpiresAt } = props;
    await DBOS.startWorkflow(this.registered, {
      workflowID: `jira-app-account-${installationId}-${installedAt.getTime()}-${loginExpiresAt.getTime()}`,
    })(installationId);
  }

  private async lookUp(installationId: string): Promise<void> {
    const ask = () =>
      DBOS.runStep(() => this.ask(installationId), {
        name: 'jiraAppAskAccount',
      });
    if ((await ask()) === 'settling') {
      await DBOS.sleep(this.props.rules.settlingMilliseconds);
      await ask();
    }
  }

  private async ask(installationId: string): Promise<AccountAnswer> {
    const install = await this.props.installs.find(installationId);
    if (
      !install?.sealedLogin ||
      !install.loginExpiresAt ||
      install.loginExpiresAt <= new Date()
    ) {
      return 'noLogin';
    }
    const token = this.props.seal.open({
      installationId,
      sealed: install.sealedLogin,
    });
    if (token === null) {
      return 'noLogin';
    }

    try {
      const { accountId } = await this.props.inspector.inspect({
        site: install.site,
        baseUrl: install.baseUrl,
        accessToken: token,
      });
      await this.props.installs.saveAccount({ installationId, accountId });
      return 'saved';
    } catch (error) {
      if (
        error instanceof SiteCredentialsRejectedError ||
        error instanceof SiteAccessDeniedError
      ) {
        return this.refused(install, install.loginExpiresAt);
      }
      if (
        error instanceof SiteNotFoundError ||
        error instanceof SiteUnavailableError
      ) {
        DBOS.logger.warn(
          `Asking Jira for the app's account failed: ${error.name}`,
        );
        return 'unanswered';
      }
      throw error;
    }
  }

  private async refused(
    asked: JiraAppInstall,
    loginExpiresAt: Date,
  ): Promise<AccountAnswer> {
    const at = new Date();
    if (this.props.rules.isSettling(asked, at)) {
      return 'settling';
    }
    await this.props.installs.change(asked.installationId, (stored) =>
      this.props.rules.afterRefusal(stored, { loginExpiresAt, at }),
    );
    return 'refused';
  }
}
