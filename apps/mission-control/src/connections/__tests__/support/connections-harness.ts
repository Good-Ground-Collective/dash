import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  connectFlowCapability,
  followableProjectsCapability,
  InMemoryIntegrationRegistry,
  type Integration,
  projectsTokenCapability,
} from '@dash/integrations-core';

import { vi } from 'vitest';

import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import { FakeConnectFlow } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import {
  FakeFollowableProjects,
  InMemoryGithubProjectFollowRepository,
  RecordingGithubProjectFollowListener,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import {
  FakeFollowableWorkSearch,
  InMemoryJiraFollowRepository,
  RecordingJiraFollowListener,
} from '#src/connections/__tests__/support/jira-follow-support.ts';
import {
  InMemoryConnectionRepository,
  InMemoryInstallRequestRepository,
  InMemoryLinkedAccountRepository,
  InMemoryWebhookDeliveryRepository,
} from '#src/connections/__tests__/support/in-memory-connections.ts';
import {
  FakeJiraIntegration,
  FakeSiteCredentialInspector,
  InMemoryJiraSiteRepository,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import {
  FakeProjectsTokenInspector,
  InMemoryProjectsTokenRepository,
} from '#src/connections/__tests__/support/projects-token-support.ts';
import { ConnectionsModule } from '#src/connections/module.ts';
import { SealedJiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import { SealedProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

export const adaId = '00000000-0000-4000-8000-00000000000a';
export const graceId = '00000000-0000-4000-8000-00000000000b';
export const webOrigin = 'http://localhost:5173';
export const baseUrl = 'http://localhost:3000';
export const secret = 'test-secret-that-is-at-least-32-characters';
export const projectsTokenSecret =
  'projects-secret-that-is-at-least-32-characters';
export const jiraTokenSecret =
  'jira-secret-that-is-at-least-32-characters-long';
export const fixedNow = new Date('2026-11-26T12:00:00Z');

/** Offers the fake connect flow and token inspector as the `github` provider, so routes sit where GitHub's will. */
class FakeIntegration implements Integration {
  readonly id = 'github';
  readonly provider = 'github';
  private readonly capabilities: Capabilities;

  constructor(props: {
    flow: FakeConnectFlow;
    inspector: FakeProjectsTokenInspector;
    projects: FakeFollowableProjects;
  }) {
    this.capabilities = CapabilitySet.empty()
      .with(connectFlowCapability, props.flow)
      .with(projectsTokenCapability, props.inspector)
      .with(followableProjectsCapability, props.projects);
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}

/**
 * The connections module over in-memory storage and a fake provider. A `session=<user id>`
 * cookie signs that person in. Tests freeze the clock at `fixedNow` with `freezeClock`.
 */
export class ConnectionsHarness {
  readonly flow = new FakeConnectFlow();
  readonly connections = new InMemoryConnectionRepository();
  readonly linkedAccounts = new InMemoryLinkedAccountRepository();
  readonly installRequests = new InMemoryInstallRequestRepository();
  readonly deliveries = new InMemoryWebhookDeliveryRepository();
  readonly projectsTokenRows = new InMemoryProjectsTokenRepository();
  readonly projectsTokenInspector = new FakeProjectsTokenInspector();
  readonly projectsTokenVault = new SealedProjectsTokenVault({
    tokens: this.projectsTokenRows,
    cipher: new AesGcmTokenCipher({ secret: projectsTokenSecret }),
  });
  readonly jiraSiteRows = new InMemoryJiraSiteRepository();
  readonly siteCredentialInspector = new FakeSiteCredentialInspector();
  readonly jiraSiteVault = new SealedJiraSiteVault({
    sites: this.jiraSiteRows,
    cipher: new AesGcmTokenCipher({ secret: jiraTokenSecret }),
  });
  readonly jiraFollowRows = new InMemoryJiraFollowRepository();
  readonly followableWorkSearch = new FakeFollowableWorkSearch();
  readonly followListener = new RecordingJiraFollowListener();
  readonly githubProjectFollowRows =
    new InMemoryGithubProjectFollowRepository();
  readonly followableProjects = new FakeFollowableProjects();
  readonly projectFollowListener = new RecordingGithubProjectFollowListener();
  readonly webhookEvents = new InMemoryWebhookEventRegistry();
  readonly module: ConnectionsModule;
  private app: ZodFastifyInstance | undefined;

  private readonly logLevel: 'info' | 'silent';

  constructor(
    props: {
      offerFlow?: boolean;
      logLevel?: 'info' | 'silent';
      listeners?: readonly ConnectListener[];
    } = {},
  ) {
    this.logLevel = props.logLevel ?? 'silent';
    this.module = new ConnectionsModule({
      registry: new InMemoryIntegrationRegistry({
        integrations:
          props.offerFlow === false
            ? []
            : [
                new FakeIntegration({
                  flow: this.flow,
                  inspector: this.projectsTokenInspector,
                  projects: this.followableProjects,
                }),
                new FakeJiraIntegration({
                  inspector: this.siteCredentialInspector,
                  finder: this.followableWorkSearch,
                }),
              ],
      }),
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : { principalId: userId, kind: 'user', expiresAt: fixedNow };
        },
      },
      connections: this.connections,
      linkedAccounts: this.linkedAccounts,
      installRequests: this.installRequests,
      deliveries: this.deliveries,
      webhookEvents: this.webhookEvents,
      secret,
      projectsTokenVault: this.projectsTokenVault,
      jiraSiteVault: this.jiraSiteVault,
      jiraFollowing: {
        repository: this.jiraFollowRows,
        listeners: [this.followListener],
      },
      githubProjectFollowing: {
        repository: this.githubProjectFollowRows,
        listeners: [this.projectFollowListener],
      },
      baseUrl,
      webOrigin,
      listeners: props.listeners,
    });
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [webOrigin],
        environment: 'test',
        logLevel: this.logLevel,
      },
      modules: [this.module],
    }).build();
    return this.app;
  }

  /** The state `GET /connect` puts in the authorize or install URL for `userId`. */
  async issuedState(props: {
    userId: string;
    url: 'authorizeUrl' | 'installUrl';
  }): Promise<string> {
    const app = await this.start();
    const response = await app.inject({
      url: '/integrations/github/connect?returnTo=/setup/github',
      headers: ConnectionsHarness.cookie(props.userId),
    });
    return ConnectionsHarness.stateOf(
      response.json<Record<string, string>>()[props.url],
    );
  }

  /** Authorizes the app as `userId` through the OAuth callback. */
  async link(props: { userId: string }): Promise<void> {
    const state = await this.issuedState({ ...props, url: 'authorizeUrl' });
    await (
      await this.start()
    ).inject({
      url: `/integrations/github/callback?code=good&state=${state}`,
      headers: ConnectionsHarness.cookie(props.userId),
    });
  }

  async stop(): Promise<void> {
    await this.app?.close();
    this.app = undefined;
  }

  static freezeClock(): void {
    vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
  }

  static cookie(userId: string) {
    return { cookie: `session=${userId}` };
  }

  /** The `state` query parameter of a URL the routes handed out. */
  static stateOf(url: string | undefined): string {
    return new URL(url ?? '').searchParams.get('state') ?? '';
  }
}
