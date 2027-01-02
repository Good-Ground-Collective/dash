import {
  type SiteApp,
  type SiteAppCall,
  type SiteAppCallRefusal,
  SiteAppCallRefusedError,
  siteAppEnvironmentSchema,
  SiteAppKeysUnreachableError,
  type SiteAppLogin,
  SiteAppLoginRefusedError,
  SiteAppSiteUnansweredError,
} from '@dash/integrations-core';
import {
  createRemoteJWKSet,
  customFetch,
  decodeJwt,
  errors,
  type JWTPayload,
  jwtVerify,
  type JWTVerifyGetKey,
} from 'jose';
import { z } from 'zod';

import { forgeInstallPlaceSchema } from '#src/contracts/forge-invocation/forge-install-place.ts';
import { forgeInvocationClaimsSchema } from '#src/contracts/forge-invocation/forge-invocation-claims.ts';
import { forgeInvocationHeadersSchema } from '#src/contracts/forge-invocation/forge-invocation-headers.ts';
import { jiraFetchSchema } from '#src/contracts/jira-connection.ts';
import { jiraMyselfSchema } from '#src/contracts/jira-myself.ts';

const issuer = 'forge/invocation-token';
/** A token lasts about 25 seconds, so the two clocks may differ by this much. */
const clockToleranceSeconds = 10;

const jiraSiteAppPropsSchema = z.object({
  appId: z.string().min(1).describe('The app’s full id, an ARI.'),
  environment: siteAppEnvironmentSchema,
  keysAddress: z
    .url()
    .default('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'),
  keysTimeoutMs: z
    .number()
    .int()
    .positive()
    .default(3000)
    .describe('Below the 5 seconds Atlassian waits for an answer.'),
  accountTimeoutMs: z.number().int().positive().default(10_000),
  fetch: jiraFetchSchema,
});

/**
 * Atlassian's side of one Forge app installed on Jira sites. Calls are checked against
 * Atlassian's published keys, which are fetched when first needed and kept for a while.
 * Redirects are never followed and no request is retried here. Errors carry neither a token nor Atlassian's answer.
 */
export class JiraSiteApp implements SiteApp {
  private readonly props: z.output<typeof jiraSiteAppPropsSchema>;
  private readonly keys: JWTVerifyGetKey;

  constructor(props: z.input<typeof jiraSiteAppPropsSchema>) {
    this.props = jiraSiteAppPropsSchema.parse(props);
    this.keys = createRemoteJWKSet(new URL(this.props.keysAddress), {
      timeoutDuration: this.props.keysTimeoutMs,
      [customFetch]: this.props.fetch,
    });
  }

  async verifyCall(props: {
    headers: Readonly<Record<string, string | string[] | undefined>>;
  }): Promise<SiteAppCall> {
    const sent = forgeInvocationHeadersSchema.safeParse(props.headers);
    if (!sent.success) {
      throw new SiteAppCallRefusedError({ reason: 'noToken' });
    }

    const claims = forgeInvocationClaimsSchema.safeParse(
      await this.signedPayload(sent.data.token),
    );
    if (!claims.success) {
      throw new SiteAppCallRefusedError({ reason: 'claims' });
    }
    const { appId, environment, place, ...call } = claims.data;
    if (appId !== this.props.appId) {
      throw new SiteAppCallRefusedError({ reason: 'app' });
    }
    if (environment !== this.props.environment) {
      throw new SiteAppCallRefusedError({ reason: 'environment' });
    }

    const found = forgeInstallPlaceSchema.safeParse(place);
    if (!found.success) {
      throw new SiteAppCallRefusedError({ reason: 'site' });
    }
    return {
      ...call,
      ...found.data,
      environment: this.props.environment,
      login: this.loginOf(sent.data.login),
    };
  }

  async accountOf(props: {
    baseUrl: string;
    token: string;
  }): Promise<{ accountId: string }> {
    const response = await this.askMyself(props);
    if (response.status === 401 || response.status === 403) {
      throw new SiteAppLoginRefusedError();
    }

    const answer = jiraMyselfSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (response.status !== 200 || !answer.success) {
      throw new SiteAppSiteUnansweredError();
    }
    return { accountId: answer.data.accountId };
  }

  private async askMyself(props: {
    baseUrl: string;
    token: string;
  }): Promise<Response> {
    const base = props.baseUrl.replace(/\/+$/u, '');
    try {
      return await this.props.fetch(`${base}/rest/api/3/myself`, {
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${props.token}`,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(this.props.accountTimeoutMs),
      });
    } catch {
      throw new SiteAppSiteUnansweredError();
    }
  }

  private async signedPayload(token: string): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(token, this.keyFor, {
        algorithms: ['RS256'],
        issuer,
        audience: this.props.appId,
        clockTolerance: clockToleranceSeconds,
        requiredClaims: ['exp', 'nbf', 'iat'],
      });
      return payload;
    } catch (error) {
      if (!(error instanceof errors.JOSEError)) {
        throw error;
      }
      throw new SiteAppCallRefusedError({ reason: this.refusalFor(error) });
    }
  }

  /** Tells a key that isn't published, which refuses the call, from keys that can't be had. */
  private readonly keyFor: JWTVerifyGetKey = async (header, token) => {
    try {
      return await this.keys(header, token);
    } catch (error) {
      if (
        error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JWKSMultipleMatchingKeys
      ) {
        throw error;
      }
      throw new SiteAppKeysUnreachableError();
    }
  };

  private refusalFor(error: errors.JOSEError): SiteAppCallRefusal {
    if (error instanceof errors.JWTExpired) {
      return 'expired';
    }
    if (!(error instanceof errors.JWTClaimValidationFailed)) {
      return 'unverified';
    }
    if (error.claim === 'nbf' && error.reason === 'check_failed') {
      return 'notYetValid';
    }
    if (error.claim === 'iss') {
      return 'issuer';
    }
    return error.claim === 'aud' ? 'audience' : 'claims';
  }

  private loginOf(token: string | undefined): SiteAppLogin | null {
    if (token === undefined) {
      return null;
    }
    try {
      const expiresAt = new Date(z.int().parse(decodeJwt(token).exp) * 1000);
      return expiresAt.getTime() > Date.now() ? { token, expiresAt } : null;
    } catch {
      return null;
    }
  }
}
