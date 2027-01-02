import { DBOS } from '@dbos-inc/dbos-sdk';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { IntegrationsModule } from '#src/integrations/module.ts';
import { ForgeCaller } from '#src/jira-app/__tests__/support/forge-caller.ts';
import { JiraAppDatabase } from '#src/jira-app/__tests__/support/jira-app-database.ts';
import { JiraAppModule } from '#src/jira-app/module.ts';
import { DrizzleJiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { CapturedLog } from '#src/platform/exposures/http/__tests__/support/captured-log.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const tableSchema = z.object({ schema: z.string(), name: z.string() });

export const jiraAppTokenSecret = 'jira-app-test-token-secret-that-is-long';

const servedJiraAppPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
  runtime: z.custom<DbosWorkflowRuntime>(),
  app: z.custom<ZodFastifyInstance>(),
});

/** The Jira app module as `main.ts` wires it, served over a real database and DBOS, logging everything. */
export class ServedJiraApp {
  readonly log = new CapturedLog();

  private readonly props: z.output<typeof servedJiraAppPropsSchema>;

  private constructor(props: z.input<typeof servedJiraAppPropsSchema>) {
    this.props = servedJiraAppPropsSchema.parse(props);
  }

  get database(): PostgresDatabase {
    return this.props.database;
  }

  async post(
    address: 'events' | 'token' | 'uninstall',
    headers: Record<string, string>,
    body?: string,
  ) {
    return this.props.app.inject({
      method: 'POST',
      url: `/integrations/jira/app/${address}`,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body !== undefined && { payload: body }),
    });
  }

  async install(installationId: string) {
    return new DrizzleJiraAppInstallRepository({
      database: this.props.database,
    }).find(installationId);
  }

  /** Waits for every account lookup of installs whose id holds `idPart`, and answers their inputs. */
  async lookups(idPart: string) {
    const all = await DBOS.listWorkflows({
      workflowName: 'jiraAppAccountLookup',
      loadInput: true,
    });
    const own = all.filter(({ workflowID }) => workflowID.includes(idPart));
    await Promise.all(
      own.map(({ workflowID }) =>
        DBOS.retrieveWorkflow(workflowID).getResult(),
      ),
    );
    return own.map(({ input }) => input);
  }

  /** Which of `tokens` show, by their signature, in a captured log line or a stored row. */
  async leaked(tokens: readonly string[]): Promise<string[]> {
    const seen = `${await this.everyRow()}\n${this.log.text()}`;
    return tokens.filter((token) =>
      seen.includes(token.slice(token.lastIndexOf('.') + 1)),
    );
  }

  /** Every row of every table of Mission Control's and DBOS's schemas, as text. */
  async everyRow(): Promise<string> {
    const { database } = this.props;
    const tables = await database.system.execute(
      sql`select table_schema as schema, table_name as name from information_schema.tables where table_schema in ('public', 'dbos') and table_type = 'BASE TABLE'`,
    );
    const rows = await Promise.all(
      z
        .array(tableSchema)
        .parse(tables.rows)
        .map(async ({ schema, name }) => {
          const found = await database.system.execute(
            sql`select t::text as row from ${sql.identifier(schema)}.${sql.identifier(name)} as t`,
          );
          return JSON.stringify(found.rows);
        }),
    );
    return rows.join('\n');
  }

  async stop(): Promise<void> {
    await this.props.app.close();
    await this.props.runtime.shutdown();
    await this.props.database.close();
  }

  /** `forge.fetch` must already stand in for the global `fetch`. */
  static async start(props: {
    serverUrl: string;
    name: string;
  }): Promise<ServedJiraApp> {
    const { database, url } = await JiraAppDatabase.create(props);
    const module = new JiraAppModule({
      settings: {
        appId: ForgeCaller.APP_ID,
        environment: 'PRODUCTION',
        tokenSecret: jiraAppTokenSecret,
        installUrl: null,
      },
      database,
      integrations: new IntegrationsModule({ githubApp: null }),
    });
    const app = await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'trace' },
      modules: [module],
    }).build();
    const runtime = new DbosWorkflowRuntime({
      databaseUrl: url,
      logLevel: 'trace',
    });
    const served = new ServedJiraApp({ database, runtime, app });
    served.log.attach(app);

    await app.ready();
    module.registerWorkflows();
    await runtime.launch();
    await module.activate();
    return served;
  }
}
