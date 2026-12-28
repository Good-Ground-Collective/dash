import { z } from 'zod';

import { DrizzleAgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { AuthModule } from '#src/auth/module.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { DrizzleLinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { TokenVaults } from '#src/connections/services/token-vaults/token-vaults.ts';
import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { DrizzleGithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { IntegrationsModule } from '#src/integrations/module.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DrizzleObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import { DrizzleObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { StoredSessionQuestions } from '#src/questions/services/session-questions/stored-session-questions.ts';
import { inventoryEnvironment } from '#src/platform/exposures/http/__tests__/support/inventory-environment.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { testBudgetDefaults } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
import { DrizzleOwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';

const sourcesPropsSchema = z.object({
  environment: z.custom<NodeJS.ProcessEnv>().default(inventoryEnvironment),
  database: z.custom<Database>().default(() => new UnconnectedDatabase()),
  auth: z.custom<AuthModule>().default(() => new ServiceAccountHarness().auth),
});

export type MissionControlHttpSourcesProps = z.input<typeof sourcesPropsSchema>;

/** The database, configuration, authentication and stores the HTTP modules of `MissionControlHttpModules` are built on. By default the database is unconnected and Better Auth keeps everything in memory. */
export class MissionControlHttpSources {
  readonly config: AppConfig;
  readonly database: Database;
  readonly auth: AuthModule;
  readonly servicePrincipals: DrizzleServicePrincipalRepository;
  readonly agentSessions: DrizzleAgentSessionRepository;
  readonly workspaces: WorkspacesModule;
  readonly integrations: IntegrationsModule;
  readonly connectionRepository: DrizzleConnectionRepository;
  readonly linkedAccounts: DrizzleLinkedAccountRepository;
  readonly webhookEvents = new InMemoryWebhookEventRegistry();
  readonly vaults: TokenVaults;
  readonly githubRecords: DrizzleGithubRecordReader;
  readonly liveEvents = new InProcessLiveEvents();
  readonly sessionQuestions: StoredSessionQuestions;
  readonly objectiveRecords: DrizzleObjectiveRecordReader;
  readonly objectiveOverlays: DrizzleObjectiveOverlayRepository;
  readonly ownerTimeZone: DrizzleOwnerTimeZoneReader;

  constructor(input: MissionControlHttpSourcesProps = {}) {
    const { environment, database, auth } = sourcesPropsSchema.parse(input);
    this.config = new AppConfig(environment);
    this.database = database;
    this.auth = auth;
    this.servicePrincipals = new DrizzleServicePrincipalRepository({
      database,
    });
    this.agentSessions = new DrizzleAgentSessionRepository({ database });
    this.workspaces = WorkspacesModule.on({
      config: { budgetDefaults: testBudgetDefaults },
      database,
      auth,
    });
    this.integrations = new IntegrationsModule({
      githubApp: this.config.githubApp,
    });
    this.connectionRepository = new DrizzleConnectionRepository({ database });
    this.linkedAccounts = new DrizzleLinkedAccountRepository({ database });
    this.vaults = new TokenVaults({ database, secrets: this.config });
    this.githubRecords = new DrizzleGithubRecordReader({ database });
    this.sessionQuestions = StoredSessionQuestions.on({
      database,
      liveEvents: this.liveEvents,
    });
    this.objectiveRecords = new DrizzleObjectiveRecordReader({ database });
    this.objectiveOverlays = new DrizzleObjectiveOverlayRepository({
      database,
    });
    this.ownerTimeZone = new DrizzleOwnerTimeZoneReader({ database });
  }
}
