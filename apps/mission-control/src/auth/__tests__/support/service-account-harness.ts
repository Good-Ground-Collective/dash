import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
  type MemoryWorkspaceRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import {
  InMemoryWorkspaceInvites,
  type MemoryInviteRow,
} from '#src/workspaces/__tests__/support/invites/in-memory-workspace-invites.ts';
import type { VerifiedDevice } from '#src/auth/contracts/device-token.ts';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { makeSignature } from 'better-auth/crypto';
import { z } from 'zod';

import {
  InMemoryServicePrincipalRepository,
  type MemoryUserRow,
} from '#src/auth/__tests__/support/in-memory-service-principals.ts';
import { codeRequestWireSchema } from '#src/auth/contracts/bench-pairing.ts';
import {
  type CreatedServiceAccount,
  createdServiceAccountSchema,
  type NewServiceAccount,
  type ServiceAccountChanges,
} from '#src/auth/contracts/service-account.ts';
import { InMemoryDeviceTokenRepository } from '#src/auth/__tests__/support/in-memory-device-token-repository.ts';
import { AuthModule } from '#src/auth/module.ts';
import {
  type DeviceRegistry,
  StoredDeviceRegistry,
} from '#src/auth/services/device-registry/device-registry.ts';

const secret = 'test-secret-that-is-at-least-32-characters';

const issuedCodeSchema = z
  .object({
    user_code: z.string(),
    device_code: z.string(),
  })
  .transform((wire) => ({
    userCode: wire.user_code,
    deviceCode: wire.device_code,
  }));
const deviceTokenApiSchema = z.object({
  deviceToken: z.custom<(input: { body: object }) => Promise<object>>(
    (value) => value instanceof Function,
  ),
});
export const harnessWebOrigin = 'http://localhost:5173';

/** A memory-adapter row, typed only as far as tests read it. */
export interface HarnessRow {
  id: string;
  createdAt?: Date;
  expiresAt?: Date | null;
  key?: string;
  token?: string;
  userId?: string;
}

/** Device tokens held in a map from token to the person who owns it, for tests that sign a phone in, ahead of a registry over memory that mints, lists and revokes the rest. */
class MapDeviceRegistry implements DeviceRegistry {
  private readonly tokens: Map<string, string>;
  private readonly minted = new StoredDeviceRegistry({
    tokens: new InMemoryDeviceTokenRepository(),
  });

  constructor(props: { tokens: Map<string, string> }) {
    this.tokens = props.tokens;
  }

  async verify(props: { token: string }): Promise<VerifiedDevice | null> {
    const personId = this.tokens.get(props.token);
    return personId === undefined
      ? this.minted.verify(props)
      : { deviceId: props.token, personId, workspaceId: null };
  }

  switchWorkspace(
    props: Parameters<DeviceRegistry['switchWorkspace']>[0],
  ): ReturnType<DeviceRegistry['switchWorkspace']> {
    return this.minted.switchWorkspace(props);
  }

  issue(
    props: Parameters<DeviceRegistry['issue']>[0],
  ): ReturnType<DeviceRegistry['issue']> {
    return this.minted.issue(props);
  }

  listFor(props: { personId: string }): ReturnType<DeviceRegistry['listFor']> {
    return this.minted.listFor(props);
  }

  revoke(props: { personId: string; deviceId: string }): Promise<boolean> {
    return this.minted.revoke(props);
  }

  async signOut(props: { token: string }): Promise<boolean> {
    return this.tokens.delete(props.token) || this.minted.signOut(props);
  }
}

/** The auth module over Better Auth's memory adapter, with people to sign in and owner calls to make. */
export class ServiceAccountHarness {
  readonly tables = {
    user: new Array<MemoryUserRow>(),
    session: new Array<HarnessRow>(),
    account: new Array<HarnessRow>(),
    verification: new Array<HarnessRow>(),
    passkey: new Array<HarnessRow>(),
    setupToken: new Array<HarnessRow>(),
    recoveryCode: new Array<HarnessRow>(),
    apikey: new Array<HarnessRow>(),
    deviceCode: new Array<HarnessRow>(),
    workspace: new Array<MemoryWorkspaceRow>(),
    workspaceMember: new Array<MemoryMemberRow>(),
    workspaceInvite: new Array<MemoryInviteRow>(),
  };
  /** The same workspaces the auth module reads through Better Auth. */
  readonly workspaces = new InMemoryWorkspaces({
    workspaces: this.tables.workspace,
    members: this.tables.workspaceMember,
  });
  /** The same invites the auth module reads through Better Auth. */
  readonly invites = new InMemoryWorkspaceInvites({
    invites: this.tables.workspaceInvite,
    workspaces: this.tables.workspace,
    members: this.tables.workspaceMember,
  });
  /** Device tokens the auth module accepts, each mapped to its person's id. */
  readonly deviceTokens = new Map<string, string>();
  readonly repository = new InMemoryServicePrincipalRepository({
    users: this.tables.user,
  });
  readonly deviceRegistry = new MapDeviceRegistry({
    tokens: this.deviceTokens,
  });
  readonly auth = new AuthModule({
    store: { storage: memoryAdapter(this.tables) },
    servicePrincipalRepository: this.repository,
    apiKeyPrefix: 'dash_dev_',
    deviceRegistry: this.deviceRegistry,
    secret,
    baseUrl: 'http://localhost:3000',
    webOrigin: harnessWebOrigin,
    trustedOrigins: [harnessWebOrigin],
    secureCookies: false,
  });

  /** Creates a person in the harness's one shared workspace, with a session that started just now, and returns its cookie. `inNoWorkspace` leaves them in none. */
  async signIn(
    props: { email?: string; inNoWorkspace?: boolean } = {},
  ): Promise<string> {
    const context = await this.auth.identity.auth.$context;
    const person = await context.internalAdapter.createUser(
      { name: 'Ada', email: props.email ?? 'ada@example.com' },
      { method: 'test' },
    );
    if (props.inNoWorkspace !== true) {
      this.joinSharedWorkspace({ userId: person.id });
    }
    const session = await context.internalAdapter.createSession(person.id);
    const signature = await makeSignature(session.token, secret);
    return `${context.authCookies.sessionToken.name}=${session.token}.${signature}`;
  }

  /** Signs in Grace, who works only in a workspace of her own, and answers her cookie. */
  async memberOfAnotherWorkspace(): Promise<string> {
    const email = 'grace@example.com';
    const cookie = await this.signIn({ email, inNoWorkspace: true });
    const workspace = await this.workspaces.create({
      name: 'Another workspace',
      ownerUserId: this.personIdOf({ email }),
    });
    await this.auth.identity.switchWorkspace({
      headers: new Headers({ cookie }),
      workspaceId: workspace.id,
    });
    return cookie;
  }

  /** The id of the person who signed in with `email`, failing the test when nobody did. */
  personIdOf(props: { email: string }): string {
    const person = this.tables.user.find((user) => user.email === props.email);
    if (person === undefined) {
      throw new Error(`Nobody has signed in as ${props.email}`);
    }
    return person.id;
  }

  /** Writes a session straight into the table for any principal, skipping the guard that keeps service principals out, and returns its cookie. */
  async forgeSession(props: { userId: string }): Promise<string> {
    const context = await this.auth.identity.auth.$context;
    const token = crypto.randomUUID();
    const now = new Date();

    this.tables.session.push({
      id: crypto.randomUUID(),
      token,
      userId: props.userId,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    });

    const signature = await makeSignature(token, secret);
    return `${context.authCookies.sessionToken.name}=${token}.${signature}`;
  }

  /** Exchanges a device code at the plugin's token endpoint by calling it directly, as server code would, with no HTTP request behind it. */
  async exchangeDeviceCode(props: { body: object }): Promise<void> {
    const { deviceToken } = deviceTokenApiSchema.parse(
      this.auth.identity.auth.api,
    );
    await deviceToken({ body: props.body });
  }

  /** Moves every session's start back, as if the sign-in happened `minutes` ago. */
  ageSessions(props: { minutes: number }): void {
    for (const session of this.tables.session) {
      session.createdAt = new Date(Date.now() - props.minutes * 60 * 1000);
    }
  }

  async get(props: { path: string; cookie: string }): Promise<Response> {
    return this.send({ path: props.path, cookie: props.cookie, init: {} });
  }

  async post(props: {
    path: string;
    cookie: string;
    body: object;
  }): Promise<Response> {
    return this.send({
      path: props.path,
      cookie: props.cookie,
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(props.body),
      },
    });
  }

  async patch(props: {
    path: string;
    cookie: string;
    body: object;
  }): Promise<Response> {
    return this.send({
      path: props.path,
      cookie: props.cookie,
      init: {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(props.body),
      },
    });
  }

  /** Edits a service account through the owner endpoint. */
  async updateAccount(props: {
    cookie: string;
    changes: ServiceAccountChanges;
  }): Promise<Response> {
    return this.patch({
      path: '/service-accounts/update',
      cookie: props.cookie,
      body: props.changes,
    });
  }

  /** Creates a service account through the owner endpoint, failing the test when it is refused. */
  async createAccount(props: {
    cookie: string;
    account: NewServiceAccount;
  }): Promise<CreatedServiceAccount> {
    const response = await this.post({
      path: '/service-accounts/create',
      cookie: props.cookie,
      body: props.account,
    });
    if (!response.ok) {
      throw new Error(`Create failed: ${await response.text()}`);
    }
    return createdServiceAccountSchema.parse(await response.json());
  }

  /** A bench asks for a pairing code, as its daemon does. */
  async requestBenchCode(
    props: { cookie?: string } = {},
  ): Promise<{ userCode: string; deviceCode: string }> {
    const response = await this.post({
      path: '/device/code',
      cookie: props.cookie ?? '',
      body: codeRequestWireSchema.parse({}),
    });
    const issued = issuedCodeSchema.parse(await response.json());
    return issued;
  }

  private joinSharedWorkspace(props: { userId: string }): void {
    const joined = this.tables.workspace.some(
      ({ id }) => id === foundingWorkspaceId,
    );
    if (!joined) {
      this.tables.workspace.push({
        id: foundingWorkspaceId,
        name: 'Good Ground Collective',
      });
    }
    this.tables.workspaceMember.push({
      workspaceId: foundingWorkspaceId,
      userId: props.userId,
      role: joined ? 'member' : 'owner',
      lastUsedAt: null,
      createdAt: new Date(),
    });
  }

  private async send(props: {
    path: string;
    cookie: string;
    init: RequestInit;
  }): Promise<Response> {
    const headers = new Headers(props.init.headers);
    headers.set('origin', harnessWebOrigin);
    headers.set('cookie', props.cookie);
    return this.auth.identity.handle(
      new Request(`http://localhost:3000/api/auth${props.path}`, {
        ...props.init,
        headers,
      }),
    );
  }
}
