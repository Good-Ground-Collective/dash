import { randomUUID } from 'node:crypto';

import {
  GrantRevokedError,
  type OauthSignIn,
  type ScopedUserGrant,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type {
  SignInCallbackQuery,
  SignInStartQuery,
  SignInTokenAnswer,
  SignInTokenRequest,
} from '#src/flight-rules-sign-in/contracts/sign-in-requests.ts';
import {
  AtlassianUnavailableError,
  SignInRefusedError,
} from '#src/flight-rules-sign-in/errors.ts';
import {
  SealedSignInLogin,
  type SignInLogin,
} from '#src/flight-rules-sign-in/services/sign-in-login/sign-in-login.ts';
import {
  HmacSignInPkce,
  type SignInPkce,
} from '#src/flight-rules-sign-in/services/sign-in-pkce/sign-in-pkce.ts';
import {
  SignedSignInState,
  type SignInState,
} from '#src/flight-rules-sign-in/services/sign-in-state/sign-in-state.ts';
import {
  type SignInThrottle,
  WindowSignInThrottle,
} from '#src/flight-rules-sign-in/services/sign-in-throttle/sign-in-throttle.ts';
import {
  SealedSignInTicket,
  type SignInTicket,
} from '#src/flight-rules-sign-in/services/sign-in-ticket/sign-in-ticket.ts';

/** What flight-rules needs of Jira and Confluence, and `offline_access` for the refresh token. */
const scopes = [
  'offline_access',
  'read:jira-work',
  'write:jira-work',
  'read:jira-user',
  'read:page:confluence',
  'write:page:confluence',
  'read:space:confluence',
  'read:comment:confluence',
  'write:comment:confluence',
  'read:attachment:confluence',
  'write:attachment:confluence',
  'read:content-details:confluence',
] as const;

const signInFlowPropsSchema = z.object({
  signIn: z.custom<OauthSignIn>(),
  appId: z.string().min(1).describe('The client ID of the Atlassian app.'),
  secret: z.string().min(32).describe('The login secret.'),
});

/** Signing a person in to Jira for a program on their own computer, storing nothing. */
export interface SignInFlow {
  /** The Atlassian address that starts a sign-in. */
  start(query: SignInStartQuery): string;
  /** The address on the person's computer that Atlassian's answer is handed to. */
  callback(query: SignInCallbackQuery): string;
  /** Exchanges the code in a ticket for the computer that holds its verifier, in one try. */
  token(request: SignInTokenRequest): Promise<SignInTokenAnswer>;
}

/** The sign-in through one Atlassian app. */
export class AtlassianSignInFlow implements SignInFlow {
  private readonly signIn: OauthSignIn;
  private readonly appId: string;
  private readonly state: SignInState;
  private readonly ticket: SignInTicket;
  private readonly login: SignInLogin;
  private readonly pkce: SignInPkce;
  private readonly throttle: SignInThrottle = new WindowSignInThrottle();

  constructor(props: z.input<typeof signInFlowPropsSchema>) {
    const { signIn, appId, secret } = signInFlowPropsSchema.parse(props);
    this.signIn = signIn;
    this.appId = appId;
    this.state = new SignedSignInState({ secret });
    this.ticket = new SealedSignInTicket({ secret });
    this.login = new SealedSignInLogin({ secret });
    this.pkce = new HmacSignInPkce({ secret });
  }

  start(query: SignInStartQuery): string {
    this.throttle.count([{ limit: 'start' }]);

    const { state, nonce } = this.state.issue({
      port: query.port,
      challenge: query.challenge,
      callerState: query.state,
    });
    const { codeChallenge } = this.pkce.pairFor(nonce);
    return this.signIn.authorizeUrl({ state, scopes, codeChallenge });
  }

  /** The port comes only from the signed state, and the host is always the loopback address. */
  callback(query: SignInCallbackQuery): string {
    const state = this.state.read(query.state);
    this.throttle.count([{ limit: 'callback' }]);

    const url = new URL(`http://127.0.0.1:${String(state.port)}/callback`);
    if (query.error === undefined && query.code) {
      const ticket = this.ticket.issue({ code: query.code, state });
      url.searchParams.set('ticket', ticket);
    } else {
      const error =
        query.error === 'access_denied' ? 'access_denied' : 'provider_error';
      url.searchParams.set('error', error);
    }
    url.searchParams.set('state', state.callerState);
    return url.toString();
  }

  async token(request: SignInTokenRequest): Promise<SignInTokenAnswer> {
    const { code, challenge, nonce } = this.ticket.open(request);
    this.throttle.count([{ limit: 'token' }, { limit: 'ticket', nonce }]);

    const grant = await this.exchange({ code, nonce });
    if (grant.refreshToken === null || grant.accessTokenExpiresAt === null) {
      throw new AtlassianUnavailableError({
        failure: new SignInAnswerUnexpectedError({
          provider: 'jira',
          status: 200,
        }),
      });
    }

    return {
      accessToken: grant.accessToken,
      expiresAt: grant.accessTokenExpiresAt,
      scope: grant.scope,
      login: this.login.issue({
        loginId: randomUUID(),
        appId: this.appId,
        challenge,
        refreshToken: grant.refreshToken,
      }),
    };
  }

  private async exchange(props: {
    code: string;
    nonce: string;
  }): Promise<ScopedUserGrant> {
    const { codeVerifier } = this.pkce.pairFor(props.nonce);
    try {
      return await this.signIn.exchangeCode({
        code: props.code,
        codeVerifier,
      });
    } catch (error) {
      if (error instanceof GrantRevokedError) {
        throw new SignInRefusedError();
      }
      if (
        error instanceof SignInTimedOutError ||
        error instanceof SignInUnreachableError ||
        error instanceof SignInAnswerUnexpectedError
      ) {
        throw new AtlassianUnavailableError({ failure: error });
      }
      throw error;
    }
  }
}
