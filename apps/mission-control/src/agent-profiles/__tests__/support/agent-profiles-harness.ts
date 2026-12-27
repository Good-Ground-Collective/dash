import { z } from 'zod';

import { AgentProfileFixtures } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { ClaudeTokenFixtures } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import { InMemoryClaudeTokenLoans } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-token-loans.ts';
import { InMemoryOwnedClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-owned-claude-tokens.ts';
import { InMemoryLentClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-tokens.ts';
import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { InMemoryAgentGithubApps } from '#src/agent-profiles/__tests__/support/in-memory-agent-github-apps.ts';
import { InMemoryAgentProfileBenches } from '#src/agent-profiles/__tests__/support/in-memory-agent-profile-benches.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import { agentProfileViewSchema } from '#src/agent-profiles/contracts/agent-profiles.ts';
import { RecordedRevokedRuns } from '#src/agent-profiles/__tests__/support/revocation/recorded-revoked-runs.ts';
import { AgentProfilesModule } from '#src/agent-profiles/module.ts';
import type { AgentInstallationTokens } from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';
import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { RoleBasedWorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const agentProfilesHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  app: z.custom<ZodFastifyInstance>(),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  cookie: z.string().min(1),
  otherCookie: z.string().min(1),
  tokens: z.instanceof(InMemoryClaudeTokens),
  github: z.instanceof(StubGithubAppMinting),
  installationTokens: z.custom<AgentInstallationTokens>(),
});

/** Mission Control with auth and the agent profiles module over in-memory records, a signed-in workspace owner (Ada), a second member of that workspace (Grace), and the live events published. */
export class AgentProfilesHarness {
  readonly accounts: ServiceAccountHarness;
  readonly published: LiveEvent[];
  readonly otherCookie: string;
  readonly tokens: InMemoryClaudeTokens;
  readonly github: StubGithubAppMinting;
  readonly installationTokens: AgentInstallationTokens;
  private readonly app: ZodFastifyInstance;
  private readonly cookie: string;

  private constructor(props: z.input<typeof agentProfilesHarnessPropsSchema>) {
    const parsed = agentProfilesHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.app = parsed.app;
    this.published = parsed.published;
    this.cookie = parsed.cookie;
    this.otherCookie = parsed.otherCookie;
    this.tokens = parsed.tokens;
    this.github = parsed.github;
    this.installationTokens = parsed.installationTokens;
  }

  ownerId(): string {
    return this.accounts.personIdOf({ email: 'ada@example.com' });
  }

  /** Asks as the owner unless `cookie` says otherwise; a `null` cookie asks with no session. The body is `null` when there was none. */
  async request(props: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    url: string;
    payload?: object | undefined;
    cookie?: string | null | undefined;
  }): Promise<{ statusCode: number; body: unknown }> {
    const cookie = props.cookie === undefined ? this.cookie : props.cookie;
    const response = await this.app.inject({
      method: props.method,
      url: props.url,
      headers: { origin: harnessWebOrigin, cookie: cookie ?? '' },
      ...(props.payload !== undefined && { payload: props.payload }),
    });
    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : response.json(),
    };
  }

  /** Signs in Linus, who is a member of another workspace alone, and answers their cookie. */
  async outsiderCookie(): Promise<string> {
    const email = 'linus@example.com';
    const cookie = await this.accounts.signIn({ email, inNoWorkspace: true });
    const workspace = await this.accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: this.accounts.personIdOf({ email }),
    });
    await this.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie }),
      workspaceId: workspace.id,
    });
    return cookie;
  }

  /** Gives the owner a second workspace, without switching to it, and answers its id. */
  async secondWorkspaceId(): Promise<string> {
    const workspace = await this.accounts.workspaces.create({
      name: 'A second workspace',
      ownerUserId: this.ownerId(),
    });
    return workspace.id;
  }

  async switchOwnerTo(workspaceId: string): Promise<void> {
    await this.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie: this.cookie }),
      workspaceId,
    });
  }

  /** Takes the person out of the shared workspace, while their session still names it. */
  leave(email: string): void {
    this.accounts.workspaces.removeMember({
      userId: this.accounts.personIdOf({ email }),
      workspaceId: foundingWorkspaceId,
    });
  }

  /** Creates a profile of the owner's called `name` and answers its id. */
  async createdId(name: string): Promise<string> {
    const answer = await this.request({
      method: 'POST',
      url: '/api/agent-profiles',
      payload: { name },
    });
    return agentProfileViewSchema.parse(answer.body).id;
  }

  /** Pairs a bench called `name`, the owner's and in the shared workspace unless `ownerEmail` or `workspaceId` says otherwise, and answers its service account id. */
  async benchId(
    name: string,
    ownerEmail = 'ada@example.com',
    workspaceId: string = foundingWorkspaceId,
  ): Promise<string> {
    const bench = await this.accounts.repository.create({
      ...AgentProfileFixtures.bench({
        name,
        ownerUserId: this.accounts.personIdOf({ email: ownerEmail }),
      }),
      workspaceId,
    });
    return bench.id;
  }

  /** Assigns `benchIds` to the profile `id` as the owner, the first as its default unless `defaultBenchId` says otherwise. */
  async assign(props: {
    id: string;
    benchIds: string[];
    defaultBenchId?: string | null | undefined;
  }): Promise<{ statusCode: number; body: unknown }> {
    return this.request({
      method: 'PUT',
      url: `/api/agent-profiles/${props.id}/benches`,
      payload: {
        benches: props.benchIds.map((benchId) => ({ benchId })),
        defaultBenchId:
          props.defaultBenchId === undefined
            ? props.benchIds[0]
            : props.defaultBenchId,
      },
    });
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  /** One request for each way of changing the profile `id`. */
  static writesTo(id: string) {
    const url = `/api/agent-profiles/${id}`;
    return [
      { method: 'PATCH', url, payload: { persona: 'Hi' } },
      { method: 'POST', url: `${url}/archive` },
      { method: 'POST', url: `${url}/unarchive` },
      { method: 'PUT', url: `${url}/benches`, payload: { benches: [] } },
    ] as const;
  }

  /** `claudeTokenSecret: false` starts it with no secret to seal Claude tokens with; `identities: false` turns agent identities off, as when the app key secret is unset. */
  static async start(
    props: { claudeTokenSecret?: boolean; identities?: boolean } = {},
  ): Promise<AgentProfilesHarness> {
    const accounts = new ServiceAccountHarness();
    const published: LiveEvent[] = [];
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => published.push(event));

    const profiles = new InMemoryAgentProfiles();
    const tokens = new InMemoryClaudeTokens();
    const github = new StubGithubAppMinting();
    const module = new AgentProfilesModule({
      profiles,
      assignments: new InMemoryAgentProfileBenches({
        profiles,
        principals: accounts.repository,
      }),
      principals: accounts.repository,
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      authorization: new RoleBasedWorkspaceAuthorization({
        identity: accounts.auth.identity,
        workspaces: accounts.workspaces,
      }),
      liveEvents,
      githubApps: new InMemoryAgentGithubApps(),
      appKeys:
        props.identities === false
          ? null
          : new AesGcmTokenCipher({
              secret: 'test-app-key-secret-of-32-characters',
            }),
      minting: github,
      revokedRuns: () => new RecordedRevokedRuns(),
      tokens,
      ...AgentProfilesHarness.loanStores({ accounts, profiles, tokens }),
      claudeTokenCipher:
        props.claudeTokenSecret === false ? null : ClaudeTokenFixtures.cipher(),
    });
    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [accounts.auth, module],
    }).build();
    return new AgentProfilesHarness({
      accounts,
      app,
      published,
      tokens,
      cookie: await accounts.signIn(),
      otherCookie: await accounts.signIn({ email: 'grace@example.com' }),
      github,
      installationTokens: module.installationTokens,
    });
  }

  private static loanStores(props: {
    accounts: ServiceAccountHarness;
    profiles: InMemoryAgentProfiles;
    tokens: InMemoryClaudeTokens;
  }) {
    const { accounts, ...records } = props;
    const stores = { ...records, workspaces: accounts.workspaces };
    return {
      loans: new InMemoryClaudeTokenLoans(stores),
      lent: new InMemoryLentClaudeTokens(stores),
      owned: new InMemoryOwnedClaudeTokens(stores),
    };
  }
}
