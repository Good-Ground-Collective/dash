import { drizzle } from 'drizzle-orm/node-postgres';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { PlatformModule } from '#src/platform/module.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import type { WorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

class RecordingDatabase implements Database {
  readonly events: string[];
  readonly name = 'database';
  readonly orm = drizzle.mock();
  readonly system = this.orm;

  constructor(props: { events: string[] }) {
    this.events = props.events;
  }

  async check(): Promise<void> {}

  async close(): Promise<void> {
    this.events.push('close');
  }

  async migrate(): Promise<void> {}

  inWorkspace<T>(
    _workspaceId: string,
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    return this.orm.transaction(fn);
  }
}

class RecordingWorkflowRuntime implements WorkflowRuntime {
  readonly events: string[];
  readonly name = 'workflows';
  readonly shutdownFails: boolean;

  constructor(props: { events: string[]; shutdownFails: boolean }) {
    this.events = props.events;
    this.shutdownFails = props.shutdownFails;
  }

  async check(): Promise<void> {}

  async launch(): Promise<void> {
    this.events.push('launch');
  }

  async shutdown(): Promise<void> {
    if (this.shutdownFails) {
      throw new Error('shutdown failed');
    }
    this.events.push('shutdown');
  }
}

class RecordingWorkflowModule implements WorkflowModule {
  readonly events: string[];

  constructor(props: { events: string[] }) {
    this.events = props.events;
  }

  async activate(): Promise<void> {
    this.events.push('activate');
  }

  registerWorkflows(): void {
    this.events.push('register');
  }
}

const config = new AppConfig({
  NODE_ENV: 'test',
  PORT: '0',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:54329/mission_control',
  BETTER_AUTH_SECRET: 'test-secret-that-is-at-least-32-characters',
  BETTER_AUTH_URL: 'http://localhost:3000',
});

describe('PlatformModule', () => {
  it('registers, launches and activates workflows, then stops everything', async () => {
    const events: string[] = [];
    const platform = new PlatformModule({
      config,
      database: new RecordingDatabase({ events }),
      workflows: new RecordingWorkflowRuntime({ events, shutdownFails: false }),
      httpModules: [],
      workflowModules: [new RecordingWorkflowModule({ events })],
    });

    await platform.start();
    await platform.stop();

    expect(events).toEqual([
      'register',
      'launch',
      'activate',
      'shutdown',
      'close',
    ]);
  });

  it('still closes the database when workflow shutdown fails', async () => {
    const events: string[] = [];
    const platform = new PlatformModule({
      config,
      database: new RecordingDatabase({ events }),
      workflows: new RecordingWorkflowRuntime({ events, shutdownFails: true }),
      httpModules: [],
      workflowModules: [],
    });

    await platform.start();

    await expect(platform.stop()).rejects.toThrow(AggregateError);
    expect(events).toEqual(['launch', 'close']);
  });

  it('shuts down once when stop is called twice at the same time', async () => {
    const events: string[] = [];
    const platform = new PlatformModule({
      config,
      database: new RecordingDatabase({ events }),
      workflows: new RecordingWorkflowRuntime({ events, shutdownFails: false }),
      httpModules: [],
      workflowModules: [],
    });
    await platform.start();

    await Promise.all([platform.stop(), platform.stop()]);

    expect(events).toEqual(['launch', 'shutdown', 'close']);
  });
});

class NativeWriteProbe {
  static readonly HEADER = 'Bearer native';

  /** Starts a platform whose one browser-declared write route is guarded with a locally defined native-credential predicate, and returns that route's Fastify scope. */
  static async start(): Promise<{
    platform: PlatformModule;
    scope: ZodFastifyInstance;
  }> {
    let captured: ZodFastifyInstance | undefined;
    const platform = new PlatformModule({
      config,
      database: new RecordingDatabase({ events: [] }),
      workflows: new RecordingWorkflowRuntime({
        events: [],
        shutdownFails: false,
      }),
      httpModules: [
        {
          plugin: async (scope) => {
            captured = scope;
            scope.put('/things/:id', { config: RouteWrites.browser() }, () => ({
              ok: true,
            }));
          },
        },
      ],
      workflowModules: [],
      carriesNativeCredential: (authorization) =>
        authorization === NativeWriteProbe.HEADER,
    });
    await platform.start();
    if (captured === undefined) {
      throw new Error('the module plugin did not register');
    }
    return { platform, scope: captured };
  }
}

describe('PlatformModule native credentials', () => {
  it('forwards carriesNativeCredential so a matching write needs no origin', async () => {
    const { platform, scope } = await NativeWriteProbe.start();

    const withHeader = await scope.inject({
      method: 'PUT',
      url: '/things/1',
      headers: { authorization: NativeWriteProbe.HEADER },
      payload: { ok: true },
    });
    const without = await scope.inject({
      method: 'PUT',
      url: '/things/1',
      payload: { ok: true },
    });
    await platform.stop();

    expect(withHeader.statusCode).toBe(200);
    expect(without.statusCode).toBe(403);
    expect(without.json()).toMatchObject({ code: 'ORIGIN_NOT_TRUSTED' });
  });
});

class ExitSpy {
  static silenced() {
    // SAFETY: the spy returns instead of exiting, and nothing after `process.exit` in the code under test relies on it never returning.
    return vi
      .spyOn(process, 'exit')
      .mockImplementation((() => undefined) as never);
  }
}

describe('PlatformModule stopping on signals', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stops on a signal and exits with 0', async () => {
    const events: string[] = [];
    const exit = ExitSpy.silenced();
    const platform = new PlatformModule({
      config,
      database: new RecordingDatabase({ events }),
      workflows: new RecordingWorkflowRuntime({ events, shutdownFails: false }),
      httpModules: [],
      workflowModules: [],
    });
    await platform.start();

    platform.stopOnSignals(['SIGUSR2']);
    process.emit('SIGUSR2');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledExactlyOnceWith(0));
    expect(events).toEqual(['launch', 'shutdown', 'close']);
  });

  it('exits with 1 and says why when stopping on a signal fails', async () => {
    const exit = ExitSpy.silenced();
    const report = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const platform = new PlatformModule({
      config,
      database: new RecordingDatabase({ events: [] }),
      workflows: new RecordingWorkflowRuntime({
        events: [],
        shutdownFails: true,
      }),
      httpModules: [],
      workflowModules: [],
    });
    await platform.start();

    platform.stopOnSignals(['SIGUSR2']);
    process.emit('SIGUSR2');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledExactlyOnceWith(1));
    expect(report).toHaveBeenCalledOnce();
  });
});
