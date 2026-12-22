import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import {
  HttpServer,
  type NativeCredentialTest,
} from '#src/platform/exposures/http/http-server.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

export interface PlatformModuleProps {
  config: AppConfig;
  database: Database;
  workflows: WorkflowRuntime;
  httpModules: readonly HttpModule[];
  workflowModules: readonly WorkflowModule[];
  /** Lets a write carrying a native-client credential skip the Origin check, outside `/api/auth/`. */
  carriesNativeCredential?: NativeCredentialTest | undefined;
}

/** One process, one entry point: starts DBOS and the HTTP server together and stops them together. */
export class PlatformModule {
  private readonly props: PlatformModuleProps;
  private readonly server: HttpServer;
  private stopping: Promise<void> | null = null;
  private stopServer: (() => Promise<void>) | null = null;

  constructor(props: PlatformModuleProps) {
    this.props = props;
    this.server = new HttpServer({
      config: props.config,
      modules: props.httpModules,
      carriesNativeCredential: props.carriesNativeCredential,
    });
  }

  async start(): Promise<void> {
    const { config, workflowModules, workflows } = this.props;

    const app = await this.server.build();
    this.stopServer = () => app.close();
    await app.ready();

    for (const module of workflowModules) {
      module.registerWorkflows();
    }
    await workflows.launch();
    for (const module of workflowModules) {
      await module.activate();
    }

    await app.listen({ host: config.host, port: config.port });
  }

  /** Attempts every step even when an earlier one fails, then reports all failures together. A repeat call reuses the first shutdown. */
  async stop(): Promise<void> {
    this.stopping ??= this.stopOnce();
    return this.stopping;
  }

  /** Stops on the first of each of `signals`, then exits with 0, or with 1 and the failure on stderr when stopping fails. */
  stopOnSignals(signals: readonly NodeJS.Signals[]): void {
    for (const signal of signals) {
      process.once(signal, () => {
        this.stop().then(
          () => process.exit(0),
          (cause: unknown) => {
            console.error(cause);
            process.exit(1);
          },
        );
      });
    }
  }

  private async stopOnce(): Promise<void> {
    const steps = [
      async () => this.stopServer?.(),
      async () => this.props.workflows.shutdown(),
      async () => this.props.database.close(),
    ];

    const failures: Error[] = [];
    for (const step of steps) {
      try {
        await step();
      } catch (cause) {
        failures.push(
          cause instanceof Error ? cause : new Error(String(cause)),
        );
      }
    }

    if (failures.length > 0) {
      throw new AggregateError(
        failures,
        'Mission Control did not stop cleanly',
      );
    }
  }
}
