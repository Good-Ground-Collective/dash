import {
  type CryptoKey,
  exportJWK,
  generateKeyPair,
  type JWK,
  SignJWT,
  UnsecuredJWT,
} from 'jose';
import { z } from 'zod';

const payloadSchema = z.record(z.string(), z.unknown());
const baseUrl = 'https://example.atlassian.net/gateway/api/ex/jira/cloud-1';

/** The app claim of a token, where a test may drop or replace any part. */
export interface ForgeAppClaim {
  id?: string | undefined;
  installationId?: string | undefined;
  appVersion?: string | number | undefined;
  environment?: { type: string } | undefined;
  tenantApiBaseUrl?: string | undefined;
  installation?: {
    contexts: readonly { cloudId: string; tenantApiBaseUrl: string }[];
  };
}

/** A token's claims, where a test may drop or replace any of them. */
export interface ForgeClaims {
  sub?: string | undefined;
  iss?: string | undefined;
  aud?: string | undefined;
  iat?: number | undefined;
  nbf?: number | undefined;
  exp?: number | undefined;
  app?: ForgeAppClaim | undefined;
  context?:
    { cloudId?: string | undefined; siteUrl?: string | undefined } | undefined;
}

/** Atlassian as a Forge app's backend sees it: tokens signed with its own key, and the key set at a made-up address. Fetching anything else throws. */
export class FakeForge {
  /** What the key address answers. */
  keys: () => Promise<Response>;
  readonly requested: string[] = [];
  private readonly privateKey: CryptoKey;

  private constructor(props: { privateKey: CryptoKey; published: JWK }) {
    this.privateKey = props.privateKey;
    this.keys = async () => Response.json({ keys: [props.published] });
  }

  /** What `GET /rest/api/3/myself` answers at the base address. */
  myself: (init: RequestInit | undefined) => Promise<Response> = async () =>
    Response.json({ accountId: 'app-account', displayName: 'Dash' });
  readonly fetch: typeof fetch = async (input, init) => {
    const address = String(input);
    this.requested.push(address);
    if (address === FakeForge.KEYS_ADDRESS) {
      return this.keys();
    }
    if (address === `${baseUrl}/rest/api/3/myself`) {
      return this.myself(init);
    }
    throw new Error(`Unexpected request to ${address}`);
  };

  /** A call's claims, current now. `overrides` replaces whole top-level claims. */
  claims(overrides: ForgeClaims = {}): ForgeClaims {
    const now = Math.floor(Date.now() / 1000);
    return {
      iss: 'forge/invocation-token',
      aud: FakeForge.APP_ID,
      iat: now,
      nbf: now,
      exp: now + 25,
      app: this.app(),
      context: { cloudId: 'cloud-1', siteUrl: 'https://example.atlassian.net' },
      ...overrides,
    };
  }

  app(overrides: ForgeAppClaim = {}): ForgeAppClaim {
    return {
      id: FakeForge.APP_ID,
      installationId: 'ari:cloud:ecosystem::installation/install-1',
      appVersion: '2.1.0',
      environment: { type: 'PRODUCTION' },
      tenantApiBaseUrl: baseUrl,
      ...overrides,
    };
  }

  async token(
    claims: ForgeClaims = this.claims(),
    header: { alg: string; kid: string } = { alg: 'RS256', kid: 'key-1' },
    key: CryptoKey | Uint8Array = this.privateKey,
  ): Promise<string> {
    return new SignJWT(payloadSchema.parse(claims))
      .setProtectedHeader(header)
      .sign(key);
  }

  unsigned(): string {
    return new UnsecuredJWT(payloadSchema.parse(this.claims())).encode();
  }

  async login(expiresInSeconds = 3600): Promise<string> {
    return this.token({
      sub: 'app-login',
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    });
  }

  async headers(
    claims: ForgeClaims = this.claims(),
    login?: string,
  ): Promise<Record<string, string>> {
    return {
      authorization: `Bearer ${await this.token(claims)}`,
      ...(login !== undefined && { 'x-forge-oauth-system': login }),
    };
  }

  static readonly APP_ID =
    'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000001';
  static readonly KEYS_ADDRESS = 'https://keys.forge.test/jwks.json';
  static readonly BASE_URL = baseUrl;

  static async create(): Promise<FakeForge> {
    const pair = await generateKeyPair('RS256', { extractable: true });
    const published = {
      ...(await exportJWK(pair.publicKey)),
      kid: 'key-1',
      alg: 'RS256',
    };
    return new FakeForge({ privateKey: pair.privateKey, published });
  }
}
