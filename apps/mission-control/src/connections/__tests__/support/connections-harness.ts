import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  connectFlowCapability,
  followableProjectsCapability,
  guestTokenCapability,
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
  FakeGuestTokenInspector,
  InMemoryGithubGuestRepository,
} from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import {
  FakeFollowableWorkSearch,
  InMemoryJiraFollowRepository,
  RecordingJiraFollowListener,
} from '#src/connections/__tests__/support/jira-follow-support.ts';
import { FakeSiteWebhookAdministration } from '#src/connections/__tests__/support/jira-webhooks/fake-site-webhook-administration.ts';
import { InMemoryJiraSiteWebhookRepository } from '#src/connections/__tests__/support/jira-webhooks/jira-webhook-support.ts';
import {
  InMemoryConnectionRepository,
  InMemoryLinkedAccountRepository,
  InMemoryWebhookDeliveryRepository,
} from '#src/connections/__tests__/support/in-memory-connections.ts';
import { InMemoryInstallRequests } from '#src/connections/__tests__/support/install-requests/in-memory-install-requests.ts';
import {
  FakeJiraIntegration,
  FakeSiteCredentialInspector,
  InMemoryJiraSiteRepository,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import {
  FakeProjectsTokenInspector,
  InMemoryProjectsTokenRepository,
} from '#src/connections/__tests__/support/projects-token-support.ts';
import { RecordedRevokedRuns } from '#src/agent-profiles/__tests__/support/revocation/recorded-revoked-runs.ts';
import { ConnectionsModule } from '#src/connections/module.ts';
import { SealedGithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import { SealedJiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import { SealedJiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';
import { SealedProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { WorkspaceRole } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import { RoleBasedWorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

export const adaId = '00000000-0000-4000-8000-00000000000a';
export const graceId = '00000000-0000-4000-8000-00000000000b';
/** The workspace Grace owns. Ada owns the founding one. */
export const graceWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
export const webOrigin = 'http://localhost:5173';
export const baseUrl = 'http://localhost:3000';
export const secret = 'test-secret-that-is-at-least-32-characters';
export const projectsTokenSecret =
  'projects-secret-that-is-at-least-32-characters';
export const jiraTokenSecret =
  'jira-secret-that-is-at-least-32-characters-long';
export const githubGuestTokenSecret =
  'github-guest-secret-that-is-at-least-32-characters';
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
    guestInspector: FakeGuestTokenInspector;
  }) {
    this.capabilities = CapabilitySet.empty()
      .with(connectFlowCapability, props.flow)
      .with(projectsTokenCapability, props.inspector)
      .with(followableProjectsCapability, props.projects)
      .with(guestTokenCapability, props.guestInspector);
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}

/** What every signed-in person's session holds besides who they are. */
const sessionDetails = {
  kind: 'user',
  expiresAt: fixedNow,
} as const;

/** The workspace each person's session is in unless its cookie names one. */
const homeWorkspaces = new Map([
  [adaId, foundingWorkspaceId],
  [graceId, graceWorkspaceId],
]);

interface ConnectionsHarnessOptions {
  offerFlow?: boolean;
  logLevel?: 'info' | 'silent';
  listeners?: readonly ConnectListener[];
}

/**
 * The connections module over in-memory storage and a fake provider. A `session=<user id>`
 * cookie signs that person in, acting in the workspace a `workspace=<id>` cookie names, else
 * their own: Ada owns the founding workspace and Grace another one. `join` and `leave` change
 * who is in each. Tests freeze the clock at `fixedNow` with `freezeClock`.
 */
export class ConnectionsHarness {
  /** Who is in which workspace. Change it through `join` and `leave`. */
  readonly members: MemoryMemberRow[] = [];
  readonly workspaces = new InMemoryWorkspaces({ members: this.members });
  readonly flow = new FakeConnectFlow();
  readonly connections = new InMemoryConnectionRepository();
  readonly linkedAccounts = new InMemoryLinkedAccountRepository();
  /** What was stopped as people unlinked their accounts. */
  readonly unlinkedRuns = new RecordedRevokedRuns();
  readonly installRequests = new InMemoryInstallRequests();
  readonly deliveries = new InMemoryWebhookDeliveryRepository();
  readonly projectsTokenRows = new InMemoryProjectsTokenRepository();
  readonly projectsTokenInspector = new FakeProjectsTokenInspector();
  readonly projectsTokenVault = new SealedProjectsTokenVault({
    tokens: this.projectsTokenRows,
    cipher: new AesGcmTokenCipher({ secret: projectsTokenSecret }),
  });
  readonly githubGuestRows = new InMemoryGithubGuestRepository();
  readonly guestTokenInspector = new FakeGuestTokenInspector();
  readonly githubGuestVault = new SealedGithubGuestVault({
    guests: this.githubGuestRows,
    cipher: new AesGcmTokenCipher({ secret: githubGuestTokenSecret }),
  });
  readonly jiraSiteRows = new InMemoryJiraSiteRepository();
  readonly siteCredentialInspector = new FakeSiteCredentialInspector();
  readonly jiraSiteVault = new SealedJiraSiteVault({
    sites: this.jiraSiteRows,
    cipher: new AesGcmTokenCipher({ secret: jiraTokenSecret }),
  });
  readonly jiraWebhookRows = new InMemoryJiraSiteWebhookRepository();
  readonly jiraWebhookVault = new SealedJiraWebhookVault({
    webhooks: this.jiraWebhookRows,
    cipher: new AesGcmTokenCipher({ secret: jiraTokenSecret }),
  });
  readonly webhookAdministration = new FakeSiteWebhookAdministration();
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

  constructor(props: ConnectionsHarnessOptions = {}) {
    this.logLevel = props.logLevel ?? 'silent';
    for (const [userId, workspaceId] of homeWorkspaces) {
      this.join({ userId, workspaceId, role: 'owner' });
    }
    const identity = ConnectionsHarness.identity();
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
                  guestInspector: this.guestTokenInspector,
                }),
                new FakeJiraIntegration({
                  inspector: this.siteCredentialInspector,
                  finder: this.followableWorkSearch,
                  administration: this.webhookAdministration,
                }),
              ],
      }),
      identity,
      workspaces: this.workspaces,
      authorization: new RoleBasedWorkspaceAuthorization({
        identity,
        workspaces: this.workspaces,
      }),
      connections: this.connections,
      linkedAccounts: this.linkedAccounts,
      unlinkedRuns: () => this.unlinkedRuns,
      installRequests: this.installRequests,
      deliveries: this.deliveries,
      webhookEvents: this.webhookEvents,
      secret,
      projectsTokenVault: this.projectsTokenVault,
      jiraSiteVault: this.jiraSiteVault,
      jiraWebhookVault: this.jiraWebhookVault,
      githubGuestVault: this.githubGuestVault,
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

  /** Puts the person in the workspace with `role`, replacing the role they had there. */
  join(props: {
    userId: string;
    workspaceId: string;
    role: WorkspaceRole;
  }): void {
    this.leave(props);
    this.members.push({ ...props, lastUsedAt: null, createdAt: fixedNow });
  }

  leave(props: { userId: string; workspaceId: string }): void {
    const at = this.members.findIndex(
      (member) =>
        member.userId === props.userId &&
        member.workspaceId === props.workspaceId,
    );
    if (at >= 0) {
      this.members.splice(at, 1);
    }
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [webOrigin],
        environment: 'test',
        logLevel: this.logLevel,
      },
      modules: [BrowserOrigin.stamping(webOrigin), this.module],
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

  static cookie(userId: string, workspaceId?: string) {
    const session = `session=${userId}`;
    return {
      cookie:
        workspaceId === undefined
          ? session
          : `${session}; workspace=${workspaceId}`,
    };
  }

  /** The `state` query parameter of a URL the routes handed out. */
  static stateOf(url: string | undefined): string {
    return new URL(url ?? '').searchParams.get('state') ?? '';
  }

  /** Signs in whoever the cookies name. */
  private static identity() {
    return {
      session: async ({
        headers,
      }: {
        headers: Headers;
      }): Promise<PrincipalSession | null> => {
        const cookie = headers.get('cookie') ?? '';
        const userId = /session=(?<id>[\w-]+)/u.exec(cookie)?.groups?.['id'];
        if (userId === undefined) {
          return null;
        }
        const workspaceId =
          /workspace=(?<id>[\w-]+)/u.exec(cookie)?.groups?.['id'] ??
          homeWorkspaces.get(userId) ??
          null;
        return { principalId: userId, workspaceId, ...sessionDetails };
      },
    };
  }
}
