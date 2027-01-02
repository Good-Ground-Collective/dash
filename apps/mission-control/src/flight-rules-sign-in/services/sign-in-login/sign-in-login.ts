import {
  signInLoginSchema,
  type SignInLoginContents,
} from '#src/flight-rules-sign-in/contracts/sign-in-login.ts';
import {
  signInServicePropsSchema,
  type SignInServiceProps,
} from '#src/flight-rules-sign-in/contracts/sign-in-service-props.ts';
import { SignInRefusedError } from '#src/flight-rules-sign-in/errors.ts';
import {
  VersionedSignInEnvelope,
  type SignInEnvelope,
} from '#src/flight-rules-sign-in/services/sign-in-envelope/sign-in-envelope.ts';
import { SealedSignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/sealed-sign-in-protection.ts';
import { signInVerifierCheck } from '#src/flight-rules-sign-in/services/sign-in-verifier-check/sign-in-verifier-check.ts';

const context = 'flight-rules-sign-in/login';

/** What the computer that started keeps, and gives back to renew its access. */
export interface SignInLogin {
  /** A login stamped with the time it was issued. Its contents are not validated here: `open` refuses contents that fail the schema. */
  issue(login: Omit<SignInLoginContents, 'issuedAt'>): string;
  /** Throws `SignInRefusedError` unless the login is unchanged and `verifier` is the one its challenge was made from. It does not compare `appId`. */
  open(props: { login: string; verifier: string }): SignInLoginContents;
}

/** A sealed login. It has no expiry: it lasts as long as Atlassian honours its refresh token. */
export class SealedSignInLogin implements SignInLogin {
  private readonly envelope: SignInEnvelope<SignInLoginContents>;
  private readonly now: () => Date;

  constructor(props: SignInServiceProps) {
    const parsed = signInServicePropsSchema.parse(props);
    this.now = parsed.now;
    this.envelope = new VersionedSignInEnvelope({
      purpose: 'login',
      contents: signInLoginSchema,
      lifetimeSeconds: null,
      protection: new SealedSignInProtection({
        secret: parsed.secret,
        context,
      }),
      now: parsed.now,
    });
  }

  issue(login: Omit<SignInLoginContents, 'issuedAt'>): string {
    const issuedAt = Math.floor(this.now().getTime() / 1000);
    return this.envelope.wrap({ ...login, issuedAt });
  }

  open(props: { login: string; verifier: string }): SignInLoginContents {
    const contents = this.envelope.open(props.login);
    const { challenge } = contents;
    if (!signInVerifierCheck.matches({ verifier: props.verifier, challenge })) {
      throw new SignInRefusedError();
    }

    return contents;
  }
}
