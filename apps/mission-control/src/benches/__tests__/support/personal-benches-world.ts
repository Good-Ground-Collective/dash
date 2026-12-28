import { z } from 'zod';

import { harnessWebOrigin } from '#src/auth/__tests__/support/service-account-harness.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import {
  type BenchSettings,
  benchSettingsListSchema,
} from '#src/benches/contracts/bench-config.ts';
import { BenchSettingsRoutes } from '#src/benches/exposures/bench-settings/bench-settings-routes.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { DrizzlePersonalBenchRepository } from '#src/benches/repositories/personal-benches/personal-bench-repository.ts';
import { RepositoryOwnedBenchSettings } from '#src/benches/services/owned-bench-settings/owned-bench-settings.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const personalBenchesWorldPropsSchema = z.object({
  store: z.custom<TasksDatabase>(),
  app: z.custom<ZodFastifyInstance>(),
});

const signedInSchema = z.object({
  principalId: z.uuid(),
  workspaceId: z.uuid().nullable(),
});

/** Who a request is signed in as, and the workspace they are acting in. */
export interface PersonalBenchRequester {
  principalId: string;
  workspaceId: string | null;
}

/**
 * The bench settings routes over a migrated Postgres, where Ada paired the desk bench and Grace is
 * her colleague. A request is signed in as whoever its `x-signed-in` header names.
 */
export class PersonalBenchesWorld {
  readonly store: TasksDatabase;
  private readonly app: ZodFastifyInstance;

  private constructor(props: z.input<typeof personalBenchesWorldPropsSchema>) {
    const parsed = personalBenchesWorldPropsSchema.parse(props);
    this.store = parsed.store;
    this.app = parsed.app;
  }

  /** Asks to mark the bench `benchId` Personal, or Shared. */
  async mark(props: {
    as: PersonalBenchRequester | null;
    personal: boolean;
    benchId?: string;
  }): Promise<{ statusCode: number; body: unknown }> {
    const response = await this.app.inject({
      method: 'PUT',
      url: `/api/benches/${props.benchId ?? 'desk-bench'}/personal`,
      headers: Object.fromEntries(this.headers(props.as)),
      payload: { personal: props.personal },
    });
    return { statusCode: response.statusCode, body: response.json() };
  }

  async list(as: PersonalBenchRequester): Promise<BenchSettings[]> {
    const response = await this.app.inject({
      method: 'GET',
      url: '/api/benches/settings',
      headers: Object.fromEntries(this.headers(as)),
    });
    return benchSettingsListSchema.parse(response.json()).benches;
  }

  /** Grace joins the second workspace, so she can act in it. */
  async graceJoinsAnotherWorkspace(): Promise<PersonalBenchRequester> {
    await this.store.database.system.insert(workspaceMemberTable).values({
      workspaceId: taskIds.otherWorkspace,
      userId: taskIds.grace,
      role: 'member',
    });
    return {
      principalId: taskIds.grace,
      workspaceId: taskIds.otherWorkspace,
    };
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.store.close();
  }

  private headers(as: PersonalBenchRequester | null): Headers {
    const headers = new Headers({ origin: harnessWebOrigin });
    if (as !== null) {
      headers.set('x-signed-in', JSON.stringify(as));
    }
    return headers;
  }

  static async start(props: {
    serverUrl: string;
    name: string;
  }): Promise<PersonalBenchesWorld> {
    const store = await TasksDatabase.open(props);
    const { database } = store;
    const routes = new BenchSettingsRoutes({
      identity: {
        session: async ({ headers }) => {
          const header = headers.get('x-signed-in');
          return header === null
            ? null
            : {
                ...signedInSchema.parse(JSON.parse(header)),
                kind: 'user' as const,
                expiresAt: new Date(Date.now() + 60_000),
              };
        },
      },
      workspaces: new DrizzleWorkspaceRepository({ database }),
      settings: new RepositoryOwnedBenchSettings({
        repository: new DrizzleBenchConfigRepository({ database }),
        principals: new DrizzleServicePrincipalRepository({ database }),
        personalBenches: new DrizzlePersonalBenchRepository({ database }),
      }),
    });
    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(harnessWebOrigin),
        { plugin: async (server) => routes.register(server) },
      ],
    }).build();
    return new PersonalBenchesWorld({ store, app });
  }
}
