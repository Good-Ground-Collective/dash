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

import type { SignInLoginContents } from '#src/flight-rules-sign-in/contracts/sign-in-login.ts';
import type {
  SignInCallbackQuery,
  SignInRenewalRequest,
  SignInStartQuery,
  SignInTokenAnswer,
  SignInTokenRequest,
} from '#src/flight-rules-sign-in/contracts/sign-in-requests.ts';
import type { SignInStep } from '#src/flight-rules-sign-in/contracts/sign-in-step.ts';
import {
  AtlassianUnavailableError,
  SignInEndedError,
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

/** A grant with all a login needs. */
type RenewableGrant = ScopedUserGrant & {
  refreshToken: string;
  accessTokenExpiresAt: string;
};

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
  /**
   * Renews a login this app's sign-in issued, for the computer that holds its verifier, in one
   * try. The new login keeps the id of the old one.
   */
  renew(request: SignInRenewalRequest): Promise<SignInTokenAnswer>;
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

    const { codeVerifier } = this.pkce.pairFor(nonce);
    const grant = await this.grantFrom({
      step: 'sign-in',
      ask: () => this.signIn.exchangeCode({ code, codeVerifier }),
    });
    return this.answerWith({ grant, loginId: randomUUID(), challenge });
  }

  async renew(request: SignInRenewalRequest): Promise<SignInTokenAnswer> {
    const { loginId, challenge, refreshToken } = this.openLogin(request);
    this.throttle.count([{ limit: 'renewal' }, { limit: 'login', loginId }]);

    const grant = await this.grantFrom({
      step: 'renewal',
      ask: () => this.signIn.renewGrant({ refreshToken }),
    });
    return this.answerWith({ grant, loginId, challenge });
  }

  /** Throws `SignInEndedError` for a login that does not open, or is for another Atlassian app. */
  private openLogin(request: SignInRenewalRequest): SignInLoginContents {
    try {
      const contents = this.login.open(request);
      if (contents.appId === this.appId) {
        return contents;
      }
    } catch (error) {
      if (!(error instanceof SignInRefusedError)) {
        throw error;
      }
    }
    throw new SignInEndedError();
  }

  private async grantFrom(props: {
    step: SignInStep;
    ask: () => Promise<ScopedUserGrant>;
  }): Promise<RenewableGrant> {
    const grant = await this.askAtlassian(props);

    const { refreshToken, accessTokenExpiresAt } = grant;
    if (refreshToken === null || accessTokenExpiresAt === null) {
      throw new AtlassianUnavailableError({
        step: props.step,
        failure: new SignInAnswerUnexpectedError({
          provider: 'jira',
          status: 200,
        }),
      });
    }

    return { ...grant, refreshToken, accessTokenExpiresAt };
  }

  /**
   * The grant Atlassian answers with. A refusal, a timeout, no connection or an unexpected answer
   * is thrown as this service's error for the step. Any other error is rethrown.
   */
  private async askAtlassian(props: {
    step: SignInStep;
    ask: () => Promise<ScopedUserGrant>;
  }): Promise<ScopedUserGrant> {
    const { step, ask } = props;
    try {
      return await ask();
    } catch (error) {
      if (error instanceof GrantRevokedError) {
        throw step === 'renewal'
          ? new SignInEndedError()
          : new SignInRefusedError();
      }
      if (
        error instanceof SignInTimedOutError ||
        error instanceof SignInUnreachableError ||
        error instanceof SignInAnswerUnexpectedError
      ) {
        throw new AtlassianUnavailableError({ step, failure: error });
      }
      throw error;
    }
  }

  private answerWith(props: {
    grant: RenewableGrant;
    loginId: string;
    challenge: string;
  }): SignInTokenAnswer {
    const { grant, loginId, challenge } = props;
    return {
      accessToken: grant.accessToken,
      expiresAt: grant.accessTokenExpiresAt,
      scope: grant.scope,
      login: this.login.issue({
        loginId,
        appId: this.appId,
        challenge,
        refreshToken: grant.refreshToken,
      }),
    };
  }
}
