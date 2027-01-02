import {
  createSign,
  generateKeyPairSync,
  type KeyObject,
  randomUUID,
} from 'node:crypto';

const keysAddress =
  'https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json';
const baseUrl = 'https://example.atlassian.net/gateway/api/ex/jira/cloud-1';

/**
 * Atlassian calling the Dash app's backend, with its own signing key. Its `fetch` answers the
 * key set and Jira's account question and throws for any other address, so stubbing the global
 * `fetch` with it keeps a test off the network.
 */
export class ForgeCaller {
  /** Every token and login made, to search logs and tables for. */
  readonly issued: string[] = [];
  /** The logins Jira was asked about. */
  readonly asked: string[] = [];
  /** What Jira answers the account question with, by login. A login not listed is accepted. */
  readonly answers = new Map<string, number>();
  private readonly privateKey: KeyObject;
  private readonly published: object;

  constructor() {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    this.privateKey = pair.privateKey;
    this.published = {
      ...pair.publicKey.export({ format: 'jwk' }),
      kid: 'key-1',
      alg: 'RS256',
    };
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const address = String(input);
    if (address === keysAddress) {
      return Response.json({ keys: [this.published] });
    }
    if (address !== `${baseUrl}/rest/api/3/myself`) {
      throw new Error(`Unexpected request to ${address}`);
    }

    const login = new Headers(init?.headers)
      .get('authorization')
      ?.slice('Bearer '.length);
    const status = this.answers.get(login ?? '') ?? 200;
    this.asked.push(login ?? '');
    return status === 200
      ? Response.json({ accountId: 'app-account', displayName: 'Dash' })
      : new Response('', { status });
  };

  /** The token Atlassian puts in an uninstall's body, signed like the one in its header. */
  contextToken(): string {
    return this.signed({
      jti: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + 900,
    });
  }

  login(expiresInSeconds: number): string {
    return this.signed({
      jti: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    });
  }

  /** A call's headers. `issuedIn` moves its issue time, in seconds from now, without expiring it. */
  headers(props: {
    installationId: string;
    login?: string;
    issuedIn?: number;
    appId?: string;
    environment?: string;
  }) {
    const now = Math.floor(Date.now() / 1000);
    const appId = props.appId ?? ForgeCaller.APP_ID;
    const token = this.signed({
      iss: 'forge/invocation-token',
      aud: ForgeCaller.APP_ID,
      iat: now + (props.issuedIn ?? 0),
      nbf: now,
      exp: now + 25,
      app: {
        id: appId,
        installationId: props.installationId,
        appVersion: '1.0.0',
        environment: { type: props.environment ?? 'PRODUCTION' },
        tenantApiBaseUrl: baseUrl,
      },
      context: { cloudId: 'cloud-1', siteUrl: 'https://example.atlassian.net' },
    });
    return {
      authorization: `Bearer ${token}`,
      ...(props.login !== undefined && {
        'x-forge-oauth-system': props.login,
      }),
    };
  }

  private signed<Claims extends { exp: number }>(claims: Claims): string {
    const data = [{ alg: 'RS256', kid: 'key-1' }, claims]
      .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
      .join('.');
    const signature = createSign('RSA-SHA256')
      .update(data)
      .sign(this.privateKey, 'base64url');
    const token = `${data}.${signature}`;
    this.issued.push(token);
    return token;
  }

  static readonly APP_ID =
    'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000001';
}
