import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import {
  adaId,
  ConnectionsHarness,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeClientId,
  fakeClientSecret,
} from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import {
  fakeJiraAccount,
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { RenewingJiraServiceAccountLogins } from '#src/connections/services/jira-service-account-logins/jira-service-account-logins.ts';
import { AtlassianJiraServiceAccountProbe } from '#src/connections/services/jira-service-account-probe/jira-service-account-probe.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const jiraServiceAccountScenePropsSchema = z.object({
  harness: z.custom<ConnectionsHarness>(),
});

/** Ada's workspace with the fake site connected, where every access token the fake grants signs in as one bot. */
export class JiraServiceAccountScene {
  readonly harness: ConnectionsHarness;
  /** Logins over the harness's fakes. */
  readonly logins: RenewingJiraServiceAccountLogins;

  constructor(props: z.input<typeof jiraServiceAccountScenePropsSchema>) {
    this.harness = jiraServiceAccountScenePropsSchema.parse(props).harness;
    const { signIn, permissions, vault } = this.harness.serviceAccounts;
    this.logins = new RenewingJiraServiceAccountLogins({
      vault,
      probe: new AtlassianJiraServiceAccountProbe({
        signIn,
        permissions,
        inspector: this.harness.siteCredentialInspector,
      }),
    });
  }

  async call(props: {
    method: 'GET' | 'PUT' | 'POST' | 'DELETE';
    path?: string;
    userId?: string;
    url?: string;
    payload?: Record<string, string> | undefined;
  }): Promise<LightMyRequestResponse> {
    const app = await this.harness.start();
    const request = {
      method: props.method,
      url: `${props.url ?? JiraServiceAccountScene.URL}${props.path ?? ''}`,
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    };
    const { payload } = props;
    return app.inject(
      payload === undefined ? request : { ...request, payload },
    );
  }

  async add(clientSecret = fakeClientSecret): Promise<LightMyRequestResponse> {
    return this.call({
      method: 'PUT',
      payload: { clientId: fakeClientId, clientSecret },
    });
  }

  async check(): Promise<LightMyRequestResponse> {
    return this.call({ method: 'POST', path: '/check' });
  }

  static readonly URL = `/api/jira/agent-access/${fakeJiraSite}/service-account`;
  static readonly OWNER = {
    workspaceId: foundingWorkspaceId,
    site: fakeJiraSite,
  };

  static async connected(
    harness = new ConnectionsHarness(),
  ): Promise<JiraServiceAccountScene> {
    const app = await harness.start();
    await app.inject({
      method: 'POST',
      url: '/api/jira/sites',
      headers: ConnectionsHarness.cookie(adaId),
      payload: {
        site: fakeJiraSite,
        email: fakeJiraEmail,
        token: fakeJiraToken,
      },
    });
    for (let grant = 1; grant <= 20; grant += 1) {
      harness.siteCredentialInspector.accounts.set(
        `synthetic-access-token-${grant}`,
        { ...fakeJiraAccount, accountId: 'bot', accountName: 'Dash Bot' },
      );
    }
    return new JiraServiceAccountScene({ harness });
  }
}
