import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
import { DrizzleWorkspaceAdministrationRepository } from '#src/workspaces/repositories/workspace-administration/workspace-administration-repository.ts';
import { InProcessMembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const servedInvitesPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  app: z.custom<ZodFastifyInstance>(),
  ada: z.string(),
  grace: z.string(),
});

/** The workspaces module over the auth harness, with Ada owning the shared workspace and Grace a member of it. */
export class ServedInvites {
  readonly accounts: ServiceAccountHarness;
  readonly ada: string;
  readonly grace: string;
  private readonly app: ZodFastifyInstance;

  private constructor(props: z.input<typeof servedInvitesPropsSchema>) {
    const parsed = servedInvitesPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.app = parsed.app;
    this.ada = parsed.ada;
    this.grace = parsed.grace;
  }

  async send(props: {
    method: 'GET' | 'POST' | 'DELETE';
    path: string;
    cookie?: string;
    body?: object;
  }): Promise<{ statusCode: number; body: unknown; text: string }> {
    const response = await this.app.inject({
      method: props.method,
      url: `/api/workspaces/invites${props.path}`,
      headers: {
        origin: harnessWebOrigin,
        ...(props.cookie !== undefined && { cookie: props.cookie }),
      },
      ...(props.body !== undefined && { payload: props.body }),
    });
    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : response.json(),
      text: response.body,
    };
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<ServedInvites> {
    const accounts = new ServiceAccountHarness();
    const ada = await accounts.signIn();
    const grace = await accounts.signIn({ email: 'grace@example.com' });
    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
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
      carriesNativeCredential: () => false,
    }).build();
    return new ServedInvites({ accounts, app, ada, grace });
  }
}
