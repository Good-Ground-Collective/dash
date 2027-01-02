import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { JiraAppAccountLookupNotRegisteredError } from '#src/jira-app/errors.ts';
import type {
  JiraAppCheckOutcome,
  JiraAppInstallCheck,
} from '#src/jira-app/services/jira-app-install-check/jira-app-install-check.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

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
  installCheck: z.custom<JiraAppInstallCheck>(),
  rules: z.custom<JiraAppInstallRules>(),
});

type LookupWorkflow = (installationId: string) => Promise<void>;

/**
 * One DBOS workflow for each install and login, which checks the install. Its input is the
 * installation id, and the login is opened only inside a step. A login refused while the
 * install is settling is asked about once more after the settling time, and a refusal after
 * that removes the install. A check that got no answer is logged; the next login is asked
 * about again.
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

  private async ask(installationId: string): Promise<JiraAppCheckOutcome> {
    const outcome = await this.props.installCheck.check(installationId);
    if (outcome === 'unanswered') {
      DBOS.logger.warn('Asking Jira about the app got no answer');
    }
    return outcome;
  }
}
