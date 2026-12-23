import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { BenchPairingStub } from './bench-pairing/bench-pairing-stub.ts';

const scopesSchema = z.array(
  z.enum([
    'heartbeat:write',
    'telemetry:write',
    'artifact:serve',
    'artifact:render',
  ]),
);
const hueSchema = z
  .enum([
    'amber',
    'green',
    'blue',
    'rose',
    'violet',
    'teal',
    'orange',
    'neutral',
  ])
  .default('neutral');

const newAccountSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('bench'),
    name: z.string(),
    description: z.string(),
    benchId: z.string(),
    hue: hueSchema,
    scopes: scopesSchema,
  }),
  z.object({
    kind: z.literal('agent'),
    name: z.string(),
    description: z.string(),
    agentName: z.string(),
    hue: hueSchema,
    scopes: scopesSchema,
  }),
  z.object({
    kind: z.literal('service'),
    name: z.string(),
    description: z.string(),
    hue: hueSchema,
    scopes: scopesSchema,
  }),
]);
const editSchema = z.object({
  serviceAccountId: z.string(),
  kind: z.literal('service').optional(),
  name: z.string(),
  description: z.string(),
  hue: hueSchema,
  scopes: scopesSchema,
});
const accountRefSchema = z.object({ serviceAccountId: z.string() });
const keyRefSchema = z.object({ keyId: z.string() });

interface StubKey {
  id: string;
  start: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

interface StubAccount {
  id: string;
  kind: 'bench' | 'agent' | 'service';
  name: string;
  benchId: string | null;
  agentName: string | null;
  description: string;
  hue: string;
  scopes: string[];
  createdAt: string;
  keys: StubKey[];
}

interface StubIssuedKey {
  key: StubKey;
  secret: string;
}

export interface StubAnswer {
  status: number;
  body: object;
}

/** Mission Control's `/service-accounts` endpoints for the web e2e tests, in memory. Keys are random and never checked. Bench pairing, which makes bench accounts, is `BenchPairingStub`. */
export class ServiceAccountsStub {
  private accounts: StubAccount[] = [];
  private readonly benchPairing = new BenchPairingStub();

  reset(): void {
    this.accounts = [];
    this.benchPairing.reset();
  }

  /** The name of the bench account with this id, or `null` when there is none. */
  benchName(serviceAccountId: string): string | null {
    const account = this.accounts.find(
      (candidate) => candidate.id === serviceAccountId,
    );
    return account?.benchId == null ? null : account.name;
  }

  route(props: {
    path: string;
    body: string;
    userCode: string | null;
  }): StubAnswer {
    const body: unknown = JSON.parse(props.body || '{}');
    switch (props.path) {
      case '/service-accounts/list':
        return { status: 200, body: { serviceAccounts: this.accounts } };
      case '/service-accounts/create':
        return this.create(newAccountSchema.parse(body));
      case '/service-accounts/update':
        return this.update(editSchema.parse(body));
      case '/service-accounts/keys/create':
        return this.issue(accountRefSchema.parse(body));
      case '/service-accounts/keys/revoke':
        return this.revokeKey(keyRefSchema.parse(body));
      case '/service-accounts/revoke':
        return this.revokeAccount(accountRefSchema.parse(body));
      default:
        return this.benchPairing.route(props);
    }
  }

  private create(input: z.infer<typeof newAccountSchema>): StubAnswer {
    const identifier = ServiceAccountsStub.identifierOf(input);
    if (
      identifier !== null &&
      this.accounts.some(
        (account) => (account.benchId ?? account.agentName) === identifier,
      )
    ) {
      return {
        status: 409,
        body: {
          code: 'SERVICE_ACCOUNT_TAKEN',
          message: `A service account for “${identifier}” already exists.`,
        },
      };
    }
    const account: StubAccount = {
      id: randomUUID(),
      kind: input.kind,
      name: input.name,
      benchId: input.kind === 'bench' ? input.benchId : null,
      agentName: input.kind === 'agent' ? input.agentName : null,
      description: input.description,
      hue: input.hue,
      scopes: input.scopes,
      createdAt: new Date().toISOString(),
      keys: [],
    };
    this.accounts.push(account);
    const apiKey = this.newKey({ account });
    return { status: 200, body: { serviceAccount: account, apiKey } };
  }

  private update(input: z.infer<typeof editSchema>): StubAnswer {
    const account = this.accounts.find(
      (candidate) => candidate.id === input.serviceAccountId,
    );
    if (account === undefined) {
      return { status: 404, body: { code: 'SERVICE_ACCOUNT_NOT_FOUND' } };
    }
    account.name = input.name;
    account.description = input.description;
    account.hue = input.hue;
    account.scopes = input.scopes;
    for (const key of account.keys) {
      key.scopes = input.scopes;
    }
    if (input.kind === 'service') {
      account.kind = 'service';
      account.benchId = null;
    }
    return { status: 200, body: account };
  }

  private issue(input: z.infer<typeof accountRefSchema>): StubAnswer {
    const account = this.accounts.find(
      (candidate) => candidate.id === input.serviceAccountId,
    );
    if (account === undefined) {
      return { status: 404, body: { code: 'SERVICE_ACCOUNT_NOT_FOUND' } };
    }
    return {
      status: 200,
      body: this.newKey({ account }),
    };
  }

  private revokeKey(input: z.infer<typeof keyRefSchema>): StubAnswer {
    for (const account of this.accounts) {
      account.keys = account.keys.filter((key) => key.id !== input.keyId);
    }
    return { status: 200, body: { success: true } };
  }

  private revokeAccount(input: z.infer<typeof accountRefSchema>): StubAnswer {
    this.accounts = this.accounts.filter(
      (account) => account.id !== input.serviceAccountId,
    );
    return { status: 200, body: { success: true } };
  }

  private newKey(props: { account: StubAccount }): StubIssuedKey {
    const secret = `dash_dev_${randomBytes(32).toString('hex')}`;
    const key: StubKey = {
      id: randomUUID(),
      start: secret.slice(0, 15),
      scopes: props.account.scopes,
      createdAt: new Date().toISOString(),
      expiresAt:
        props.account.kind === 'agent'
          ? new Date(Date.now() + 90 * 86_400_000).toISOString()
          : null,
      lastUsedAt: null,
    };
    props.account.keys.push(key);
    return { key, secret };
  }

  private static identifierOf(
    input: z.infer<typeof newAccountSchema>,
  ): string | null {
    if (input.kind === 'bench') return input.benchId;
    if (input.kind === 'agent') return input.agentName;
    return null;
  }
}
