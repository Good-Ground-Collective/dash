import {
  signInServicePropsSchema,
  type SignInServiceProps,
} from '#src/flight-rules-sign-in/contracts/sign-in-service-props.ts';
import type { SignInStateContents } from '#src/flight-rules-sign-in/contracts/sign-in-state.ts';
import {
  signInTicketSchema,
  type SignInTicketContents,
} from '#src/flight-rules-sign-in/contracts/sign-in-ticket.ts';
import { SignInRefusedError } from '#src/flight-rules-sign-in/errors.ts';
import {
  VersionedSignInEnvelope,
  type SignInEnvelope,
} from '#src/flight-rules-sign-in/services/sign-in-envelope/sign-in-envelope.ts';
import { SealedSignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/sealed-sign-in-protection.ts';
import { signInVerifierCheck } from '#src/flight-rules-sign-in/services/sign-in-verifier-check/sign-in-verifier-check.ts';

export const signInTicketLifetimeSeconds = 2 * 60;
const context = 'flight-rules-sign-in/ticket';

/** What the browser carries back to the computer that started, to trade for a login. */
export interface SignInTicket {
  /** A new ticket. Its contents are not validated here: `open` refuses contents that fail the schema. */
  issue(props: {
    code: string;
    /** The state Atlassian handed back with the code. */
    state: Pick<SignInStateContents, 'challenge' | 'nonce'>;
  }): string;
  /** Throws `SignInRefusedError` unless the ticket is unchanged and unexpired and `verifier` is the one its challenge was made from. */
  open(props: { ticket: string; verifier: string }): SignInTicketContents;
}

/** A sealed ticket, valid for two minutes. */
export class SealedSignInTicket implements SignInTicket {
  private readonly envelope: SignInEnvelope<SignInTicketContents>;

  constructor(props: SignInServiceProps) {
    const parsed = signInServicePropsSchema.parse(props);
    this.envelope = new VersionedSignInEnvelope({
      purpose: 'ticket',
      contents: signInTicketSchema,
      lifetimeSeconds: signInTicketLifetimeSeconds,
      protection: new SealedSignInProtection({
        secret: parsed.secret,
        context,
      }),
      now: parsed.now,
    });
  }

  issue(props: {
    code: string;
    state: Pick<SignInStateContents, 'challenge' | 'nonce'>;
  }): string {
    const { challenge, nonce } = props.state;
    return this.envelope.wrap({ code: props.code, challenge, nonce });
  }

  open(props: { ticket: string; verifier: string }): SignInTicketContents {
    const contents = this.envelope.open(props.ticket);
    const { challenge } = contents;
    if (!signInVerifierCheck.matches({ verifier: props.verifier, challenge })) {
      throw new SignInRefusedError();
    }

    return contents;
  }
}
