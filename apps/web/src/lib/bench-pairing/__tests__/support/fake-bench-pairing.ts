import type {
  PairingApproval,
  PairingLookup,
} from '#lib/api/bench-pairing/bench-pairing-contracts.ts';
import type { BenchPairing } from '#lib/api/bench-pairing/bench-pairing.ts';
import type { PasskeyAuth } from '#lib/auth/passkey-auth.ts';
import type { PasskeyAuthError } from '#lib/auth/passkey-auth-error.ts';
import { passkeyWording } from '#lib/auth/passkey-wording.ts';
import { BenchPairingFlow } from '#lib/bench-pairing/bench-pairing-flow.ts';
import { benchPairingWording } from '#lib/bench-pairing/bench-pairing-wording.ts';

/** The person's passkey sign-ins: they succeed, or fail with `failWith`. */
export class FakeSignIns implements Pick<PasskeyAuth, 'signIn'> {
  readonly attempts: boolean[] = [];
  failWith: PasskeyAuthError | null = null;

  async signIn(props: { autofill: boolean }): Promise<void> {
    this.attempts.push(props.autofill);
    if (this.failWith !== null) throw this.failWith;
  }
}

/** Mission Control's pairing answers, as given: the lookup, and `approve` when it should refuse once. */
export class FakeBenchPairing implements BenchPairing {
  readonly looked: string[] = [];
  readonly approved: PairingApproval[] = [];
  readonly denied: string[] = [];
  private readonly lookupAnswer: PairingLookup | Error;
  private approveFailure: Error | null;

  constructor(props: { lookup: PairingLookup | Error; approve?: Error }) {
    this.lookupAnswer = props.lookup;
    this.approveFailure = props.approve ?? null;
  }

  async lookup(props: { userCode: string }): Promise<PairingLookup> {
    this.looked.push(props.userCode);
    if (this.lookupAnswer instanceof Error) throw this.lookupAnswer;
    return this.lookupAnswer;
  }

  async approve(input: PairingApproval): Promise<void> {
    if (this.approveFailure !== null) {
      const failure = this.approveFailure;
      this.approveFailure = null;
      throw failure;
    }
    this.approved.push(input);
  }

  async deny(props: { userCode: string }): Promise<void> {
    this.denied.push(props.userCode);
  }

  /** The flow over these answers, with `auth` for the passkey sign-in when the test needs to see it. */
  flow(props: { auth?: FakeSignIns } = {}): BenchPairingFlow {
    return new BenchPairingFlow({
      pairing: this,
      auth: props.auth ?? new FakeSignIns(),
      wording: benchPairingWording,
      passkeyWording,
    });
  }
}
