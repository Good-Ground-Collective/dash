import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
import { DrizzleWorkspaceAdministrationRepository } from '#src/workspaces/repositories/workspace-administration/workspace-administration-repository.ts';
import { InProcessMembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const servedMembershipsPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  app: z.custom<ZodFastifyInstance>(),
  owner: z.string(),
  member: z.string(),
  outsider: z.string(),
  apiKey: z.string(),
});

/** The workspaces module over the auth harness, with the cookies of the shared workspace's owner and member and of someone in another one. Changes to a roster reach no database. */
export class ServedMemberships {
  readonly accounts: ServiceAccountHarness;
  readonly owner: string;
  readonly member: string;
  readonly outsider: string;
  readonly apiKey: string;
  private readonly app: ZodFastifyInstance;

  private constructor(props: z.input<typeof servedMembershipsPropsSchema>) {
    const parsed = servedMembershipsPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.app = parsed.app;
    this.owner = parsed.owner;
    this.member = parsed.member;
    this.outsider = parsed.outsider;
    this.apiKey = parsed.apiKey;
  }

  async send(props: {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    url: string;
    cookie?: string;
    apiKey?: string;
    body?: object;
  }): Promise<{ statusCode: number; body: unknown }> {
    const response = await this.app.inject({
      method: props.method,
      url: props.url,
      headers: {
        origin: harnessWebOrigin,
        ...(props.cookie !== undefined && { cookie: props.cookie }),
        ...(props.apiKey !== undefined && {
          authorization: `Bearer ${props.apiKey}`,
        }),
      },
      ...(props.body !== undefined && { payload: props.body }),
    });
    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : response.json(),
    };
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<ServedMemberships> {
    const accounts = new ServiceAccountHarness();
    const owner = await accounts.signIn();
    const member = await accounts.signIn({ email: 'linus@example.com' });
    const outsider = await accounts.memberOfAnotherWorkspace();
    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        new WorkspacesModule({
          workspaces: accounts.workspaces,
          invites: accounts.invites,
          identity: accounts.auth.identity,
          administration: new DrizzleWorkspaceAdministrationRepository({
            database: new UnconnectedDatabase(),
          }),
          settings: InMemoryWorkspaceSettingsRepository.settings(),
          changes: new InProcessMembershipChanges(),
        }),
      ],
      carriesNativeCredential: (authorization) =>
        authorization.startsWith('Bearer '),
    }).build();
    const created = await accounts.createAccount({
      cookie: owner,
      account: {
        kind: 'agent',
        name: 'CI reviewer',
        agentName: 'ci-reviewer',
        description: 'Runs in GitHub Actions',
        scopes: ['heartbeat:write'],
      },
    });
    return new ServedMemberships({
      accounts,
      app,
      owner,
      member,
      outsider,
      apiKey: created.apiKey.secret,
    });
  }
}
