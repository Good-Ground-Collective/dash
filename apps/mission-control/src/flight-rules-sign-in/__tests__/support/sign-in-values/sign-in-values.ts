import { createHash } from 'node:crypto';

import { z } from 'zod';

import { SealedSignInLogin } from '#src/flight-rules-sign-in/services/sign-in-login/sign-in-login.ts';
import { SignedSignInState } from '#src/flight-rules-sign-in/services/sign-in-state/sign-in-state.ts';
import { SealedSignInTicket } from '#src/flight-rules-sign-in/services/sign-in-ticket/sign-in-ticket.ts';

const signInValuesPropsSchema = z.object({
  secret: z.string().default('test-secret-that-is-at-least-32-characters'),
});

/** The three sign-in services on one secret and one clock a test can move, with a value from each. */
export class SignInValues {
  readonly verifier = 'v'.repeat(43);
  readonly otherSecret = 'another-secret-that-is-32-characters-long';
  readonly code = 'atlassian-code';
  readonly nonce = 'state-nonce';
  readonly startedAt = new Date('2026-11-26T12:00:00Z').getTime();
  readonly states: SignedSignInState;
  readonly tickets: SealedSignInTicket;
  readonly logins: SealedSignInLogin;
  private time = this.startedAt;

  constructor(props: z.input<typeof signInValuesPropsSchema> = {}) {
    const { secret } = signInValuesPropsSchema.parse(props);
    const now = (): Date => new Date(this.time);
    this.states = new SignedSignInState({ secret, now });
    this.tickets = new SealedSignInTicket({ secret, now });
    this.logins = new SealedSignInLogin({ secret, now });
  }

  advance(milliseconds: number): void {
    this.time += milliseconds;
  }

  challengeOf(verifier: string) {
    return createHash('sha256').update(verifier).digest('base64url');
  }

  request() {
    return {
      port: 4000,
      challenge: this.challengeOf(this.verifier),
      callerState: 'caller state '.repeat(2),
    };
  }

  state(): string {
    return this.states.issue(this.request()).state;
  }

  ticket(challenge = this.request().challenge): string {
    return this.tickets.issue({
      code: this.code,
      state: { challenge, nonce: this.nonce },
    });
  }

  grant() {
    return {
      loginId: '00000000-0000-4000-8000-00000000000a',
      appId: 'atlassian-app',
      challenge: this.request().challenge,
      refreshToken: 'atlassian-refresh-token',
    };
  }

  login(): string {
    return this.logins.issue(this.grant());
  }
}
