import { randomBytes } from 'node:crypto';

import {
  signInServicePropsSchema,
  type SignInServiceProps,
} from '#src/flight-rules-sign-in/contracts/sign-in-service-props.ts';
import {
  signInStateSchema,
  type IssuedSignInState,
  type SignInStateContents,
} from '#src/flight-rules-sign-in/contracts/sign-in-state.ts';
import {
  VersionedSignInEnvelope,
  type SignInEnvelope,
} from '#src/flight-rules-sign-in/services/sign-in-envelope/sign-in-envelope.ts';
import { SignedSignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/signed-sign-in-protection.ts';

export const signInStateLifetimeSeconds = 10 * 60;

/** The `state` sent to Atlassian, which comes back on the callback. */
export interface SignInState {
  /** A new state with a fresh nonce. Its contents are not validated here: `read` refuses contents that fail the schema. */
  issue(request: Omit<SignInStateContents, 'nonce'>): IssuedSignInState;
  /** Throws `SignInRefusedError` unless the state is unchanged and unexpired. */
  read(state: string): SignInStateContents;
}

/** A signed state, valid for ten minutes. It is readable, so it carries nothing secret. */
export class SignedSignInState implements SignInState {
  private readonly envelope: SignInEnvelope<SignInStateContents>;

  constructor(props: SignInServiceProps) {
    const parsed = signInServicePropsSchema.parse(props);
    this.envelope = new VersionedSignInEnvelope({
      purpose: 'state',
      contents: signInStateSchema,
      lifetimeSeconds: signInStateLifetimeSeconds,
      protection: new SignedSignInProtection({ secret: parsed.secret }),
      now: parsed.now,
    });
  }

  issue(request: Omit<SignInStateContents, 'nonce'>): IssuedSignInState {
    const nonce = randomBytes(16).toString('base64url');
    return { state: this.envelope.wrap({ ...request, nonce }), nonce };
  }

  read(state: string): SignInStateContents {
    return this.envelope.open(state);
  }
}
