import { z } from 'zod';
import type { JiraAgentAccessList } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
import type { JiraAgentAccessClient } from '#lib/api/jira-agent-access/jira-agent-access.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** What reading the list gave. `absent` is a Mission Control too old to have it. */
export type JiraAgentAccessReading =
  | { kind: 'listed'; list: JiraAgentAccessList }
  | { kind: 'absent' }
  | { kind: 'failed'; reason: string }
  | { kind: 'signed-out' };

/** A reading as a page may carry it, without the technical reason it failed for. */
export type JiraAgentAccessState =
  Exclude<JiraAgentAccessReading, { kind: 'failed' }> | { kind: 'failed' };

/** What a change gave. `list` is null when the change was made and the list then couldn't be read. */
export type JiraAgentAccessChange =
  | { kind: 'changed'; list: JiraAgentAccessList | null }
  | { kind: 'refused'; message: string }
  | { kind: 'signed-out' };

/** The refusals these changes document, whose message from Mission Control is shown as it is. */
const refusalCodes = new Set([
  'JIRA_SITE_NOT_FOUND',
  'JIRA_SITE_ADMIN_REQUIRED',
  'JIRA_SITE_RATE_LIMITED',
  'JIRA_APP_NOT_INSTALLED',
  'JIRA_APP_NOT_CONNECTED',
  'JIRA_APP_UNAVAILABLE',
  'JIRA_SERVICE_ACCOUNT_NOT_FOUND',
  'JIRA_SERVICE_ACCOUNT_REFUSED',
  'JIRA_SERVICE_ACCOUNT_UNAVAILABLE',
  'JIRA_SERVICE_ACCOUNT_SECRET_UNREADABLE',
]);

export const jiraAgentAccessFlowPropsSchema = z.object({
  access: z.custom<JiraAgentAccessClient>(),
});

export type JiraAgentAccessFlowProps = z.input<
  typeof jiraAgentAccessFlowPropsSchema
>;

/** Reads and changes what the workspace's agents use on its Jira sites. */
export class JiraAgentAccessFlow {
  private readonly access: JiraAgentAccessClient;

  constructor(props: JiraAgentAccessFlowProps) {
    this.access = jiraAgentAccessFlowPropsSchema.parse(props).access;
  }

  async read(): Promise<JiraAgentAccessReading> {
    try {
      return { kind: 'listed', list: await this.access.list() };
    } catch (cause) {
      const status = cause instanceof MissionControlError ? cause.status : null;
      if (status === 401) return { kind: 'signed-out' };
      if (status === 404) return { kind: 'absent' };
      return { kind: 'failed', reason: String(cause) };
    }
  }

  /** Also checks an app already connected again. */
  async connectApp(props: { site: string }): Promise<JiraAgentAccessChange> {
    return this.attempt({
      failure: 'Dash couldn’t connect the app.',
      run: async () => this.access.connectApp(props),
    });
  }

  async disconnectApp(props: { site: string }): Promise<JiraAgentAccessChange> {
    return this.attempt({
      failure: 'Dash couldn’t disconnect the app.',
      run: async () => this.access.disconnectApp(props),
    });
  }

  async addServiceAccount(props: {
    site: string;
    clientId: string;
    clientSecret: string;
  }): Promise<JiraAgentAccessChange> {
    return this.attempt({
      failure: 'Dash couldn’t add the service account.',
      run: async () => {
        await this.access.addServiceAccount(props);
        return this.listAfterChange();
      },
    });
  }

  async checkServiceAccount(props: {
    site: string;
  }): Promise<JiraAgentAccessChange> {
    return this.attempt({
      failure: 'Dash couldn’t check the service account.',
      run: async () => {
        await this.access.checkServiceAccount(props);
        return this.listAfterChange();
      },
    });
  }

  async removeServiceAccount(props: {
    site: string;
  }): Promise<JiraAgentAccessChange> {
    return this.attempt({
      failure: 'Dash couldn’t remove the service account.',
      run: async () => {
        await this.access.removeServiceAccount(props);
        return this.listAfterChange();
      },
    });
  }

  /** Null when it can't be read, so a change already made is never reported as failed. */
  private async listAfterChange(): Promise<JiraAgentAccessList | null> {
    const reading = await this.read();
    return reading.kind === 'listed' ? reading.list : null;
  }

  private async attempt(props: {
    failure: string;
    run: () => Promise<JiraAgentAccessList | null>;
  }): Promise<JiraAgentAccessChange> {
    try {
      return { kind: 'changed', list: await props.run() };
    } catch (cause) {
      if (cause instanceof MissionControlError && cause.status === 401) {
        return { kind: 'signed-out' };
      }
      const shown =
        cause instanceof MissionControlError && refusalCodes.has(cause.code);
      return {
        kind: 'refused',
        message: shown ? cause.message : props.failure,
      };
    }
  }
}
