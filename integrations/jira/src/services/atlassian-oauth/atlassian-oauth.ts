import {
  GrantRevokedError,
  type OauthSignIn,
  type ScopedUserGrant,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  atlassianRefusedLoginSchema,
  atlassianTokenAnswerSchema,
} from '#src/contracts/atlassian-oauth/atlassian-token-answer.ts';
import {
  type AtlassianGrantRequest,
  atlassianTokenRequestSchema,
} from '#src/contracts/atlassian-oauth/atlassian-token-request.ts';
import { jiraFetchSchema } from '#src/contracts/jira-connection.ts';

const provider = 'jira';
const authorizeAddress = 'https://auth.atlassian.com/authorize';
const tokenAddress = 'https://auth.atlassian.com/oauth/token';

const atlassianOauthPropsSchema = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  redirectUri: z.url(),
  fetch: jiraFetchSchema,
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(10_000)
    .describe('How long Atlassian has to answer a token request.'),
});

/**
 * Atlassian's OAuth 2.0 (3LO) sign-in for one app, at `auth.atlassian.com`. Redirects are
 * never followed and no request is retried. Errors carry neither the request nor Atlassian's
 * answer, which hold the client secret, codes and tokens.
 */
export class AtlassianOauth implements OauthSignIn {
  private readonly props: z.output<typeof atlassianOauthPropsSchema>;

  constructor(props: z.input<typeof atlassianOauthPropsSchema>) {
    this.props = atlassianOauthPropsSchema.parse(props);
  }

  authorizeUrl(props: {
    state: string;
    scopes: readonly string[];
    codeChallenge?: string;
  }): string {
    const url = new URL(authorizeAddress);
    url.searchParams.set('audience', 'api.atlassian.com');
    url.searchParams.set('client_id', this.props.clientId);
    url.searchParams.set('scope', props.scopes.join(' '));
    url.searchParams.set('redirect_uri', this.props.redirectUri);
    url.searchParams.set('state', props.state);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('prompt', 'consent');

    if (props.codeChallenge !== undefined) {
      url.searchParams.set('code_challenge', props.codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
    }
    return url.toString();
  }

  async exchangeCode(props: {
    code: string;
    codeVerifier?: string;
  }): Promise<ScopedUserGrant> {
    return this.requestGrant({
      grantType: 'authorization_code',
      code: props.code,
      redirectUri: this.props.redirectUri,
      codeVerifier: props.codeVerifier,
    });
  }

  /** Atlassian disables the old refresh token, so an answer without a new one is unexpected. */
  async renewGrant(props: { refreshToken: string }): Promise<ScopedUserGrant> {
    const grant = await this.requestGrant({
      grantType: 'refresh_token',
      refreshToken: props.refreshToken,
    });
    if (grant.refreshToken === null) {
      throw new SignInAnswerUnexpectedError({ provider, status: 200 });
    }
    return grant;
  }

  private async requestGrant(
    request: AtlassianGrantRequest,
  ): Promise<ScopedUserGrant> {
    const issuedAt = Date.now();
    const { status, text } = await this.post(request);

    if (atlassianRefusedLoginSchema.safeParse(text).success) {
      throw new GrantRevokedError({ provider });
    }
    const answer = atlassianTokenAnswerSchema.safeParse(text);
    if (status !== 200 || !answer.success) {
      throw new SignInAnswerUnexpectedError({ provider, status });
    }

    const { accessToken, expiresIn, refreshToken, scope } = answer.data;
    return {
      accessToken,
      accessTokenExpiresAt: new Date(issuedAt + expiresIn * 1000).toISOString(),
      refreshToken,
      refreshTokenExpiresAt: null,
      scope,
    };
  }

  /** The timeout covers reading the body as well as waiting for the answer to start. */
  private async post(
    grant: AtlassianGrantRequest,
  ): Promise<{ status: number; text: string }> {
    const signal = AbortSignal.timeout(this.props.timeoutMs);
    try {
      const response = await this.props.fetch(tokenAddress, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify(
          atlassianTokenRequestSchema.parse({
            clientId: this.props.clientId,
            clientSecret: this.props.clientSecret,
            grant,
          }),
        ),
        redirect: 'manual',
        signal,
      });
      return { status: response.status, text: await response.text() };
    } catch {
      if (signal.aborted) {
        throw new SignInTimedOutError({ provider });
      }
      throw new SignInUnreachableError({ provider });
    }
  }
}
