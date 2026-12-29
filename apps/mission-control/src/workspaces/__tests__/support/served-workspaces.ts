import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import {
  InProcessLiveEvents,
  type LiveEvents,
} from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { deviceBearerPattern } from '#src/auth/services/identity/identity.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
import { DrizzleWorkspaceAdministrationRepository } from '#src/workspaces/repositories/workspace-administration/workspace-administration-repository.ts';
import { InProcessMembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const namedWorkspaceSchema = z.object({ id: z.string(), name: z.string() });

const servedWorkspacesPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  app: z.custom<ZodFastifyInstance>(),
  ada: z.object({ id: z.string(), cookie: z.string() }),
  other: namedWorkspaceSchema,
  graces: namedWorkspaceSchema,
});

/**
 * The workspaces routes over the auth harness, with Ada in two workspaces: the harness's shared
 * one, which she joined first, and `other`. Grace has a workspace of her own, `graces`.
 */
export class ServedWorkspaces {
  readonly accounts: ServiceAccountHarness;
  readonly app: ZodFastifyInstance;
  readonly ada: { id: string; cookie: string };
  readonly other: { id: string; name: string };
  readonly graces: { id: string; name: string };

  private constructor(props: z.input<typeof servedWorkspacesPropsSchema>) {
    const parsed = servedWorkspacesPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.app = parsed.app;
    this.ada = parsed.ada;
    this.other = parsed.other;
    this.graces = parsed.graces;
  }

  static async start(
    props: { liveEvents?: LiveEvents } = {},
  ): Promise<ServedWorkspaces> {
    const accounts = new ServiceAccountHarness();
    const cookie = await accounts.signIn();
    await accounts.signIn({
      email: 'grace@example.com',
      inNoWorkspace: true,
    });
    const id = accounts.personIdOf({ email: 'ada@example.com' });
    const other = await accounts.workspaces.create({
      name: 'Analytical Engines',
      ownerUserId: id,
    });
    const graces = await accounts.workspaces.create({
      name: 'Compilers',
      ownerUserId: accounts.personIdOf({ email: 'grace@example.com' }),
    });

    const workspaces = new WorkspacesModule({
      workspaces: accounts.workspaces,
      invites: accounts.invites,
      identity: accounts.auth.identity,
      administration: new DrizzleWorkspaceAdministrationRepository({
        database: new UnconnectedDatabase(),
      }),
      settings: InMemoryWorkspaceSettingsRepository.settings(),
      changes: new InProcessMembershipChanges(),
    });
    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        workspaces,
        workspaces.settingsHttpModule({
          liveEvents: props.liveEvents ?? new InProcessLiveEvents(),
        }),
      ],
      carriesNativeCredential: (authorization) =>
        deviceBearerPattern.test(authorization),
    }).build();
    return new ServedWorkspaces({
      accounts,
      app,
      ada: { id, cookie },
      other,
      graces,
    });
  }
}
