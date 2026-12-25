import { DrizzleAgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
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
import { StoredSessionQuestions } from '#src/questions/services/session-questions/stored-session-questions.ts';
import { inventoryEnvironment } from '#src/platform/exposures/http/__tests__/support/inventory-environment.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';
import { DrizzleOwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';

/** The database, configuration, authentication and stores the HTTP modules of `MissionControlHttpModules` are built on, over an unconnected database and Better Auth with its memory adapter. */
export class MissionControlHttpSources {
  readonly config = new AppConfig(inventoryEnvironment);
  readonly database = new UnconnectedDatabase();
  readonly servicePrincipals = new DrizzleServicePrincipalRepository({
    database: this.database,
  });
  readonly agentSessions = new DrizzleAgentSessionRepository({
    database: this.database,
  });
  readonly auth = new ServiceAccountHarness().auth;
  readonly workspaces = WorkspacesModule.on({
    database: this.database,
    auth: this.auth,
  });
  readonly integrations = new IntegrationsModule({
    githubApp: this.config.githubApp,
  });
  readonly connectionRepository = new DrizzleConnectionRepository({
    database: this.database,
  });
  readonly linkedAccounts = new DrizzleLinkedAccountRepository({
    database: this.database,
  });
  readonly webhookEvents = new InMemoryWebhookEventRegistry();
  readonly vaults = new TokenVaults({
    database: this.database,
    secrets: this.config,
  });
  readonly githubRecords = new DrizzleGithubRecordReader({
    database: this.database,
  });
  readonly liveEvents = new InProcessLiveEvents();
  readonly sessionQuestions = StoredSessionQuestions.on({
    database: this.database,
    liveEvents: this.liveEvents,
  });
  readonly objectiveRecords = new DrizzleObjectiveRecordReader({
    database: this.database,
  });
  readonly objectiveOverlays = new DrizzleObjectiveOverlayRepository({
    database: this.database,
  });
  readonly ownerTimeZone = new DrizzleOwnerTimeZoneReader({
    database: this.database,
  });
}
