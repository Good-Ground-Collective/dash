import {
  benchIdSchema,
  type PairingLookup,
  typedPairingCodeSchema,
} from '#lib/api/bench-pairing/bench-pairing-contracts.ts';
import type { BenchPairing } from '#lib/api/bench-pairing/bench-pairing.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { PasskeyAuth } from '#lib/auth/passkey-auth.ts';
import type { PasskeyWording } from '#lib/auth/passkey-wording.ts';
import type { BenchPairingWording } from '#lib/bench-pairing/bench-pairing-wording.ts';

/** What the person chose for the bench: which bench it is, and whether Dash may run harness updates and research tasks on it. */
export interface BenchChoice {
  benchId: string;
  harnessUpdate: boolean;
  tasks: boolean;
}

/**
 * Where pairing a bench is. `code` waits for the code the bench shows. `review` has the code's
 * bench waiting for a name and a decision. `reauth` holds a choice that needs a passkey sign-in
 * first, since approving needs a fresh one. `approved` and `denied` end it.
 */
export type PairingStep =
  | { step: 'code'; error: string | null }
  | { step: 'review'; pairing: PairingLookup; error: string | null }
  | {
      step: 'reauth';
      pairing: PairingLookup;
      choice: BenchChoice;
      error: string | null;
    }
  | {
      step: 'approved';
      benchId: string;
      harnessUpdate: boolean;
      tasks: boolean;
    }
  | { step: 'denied' };

export type ReviewStep = Extract<PairingStep, { step: 'review' }>;
export type ReauthStep = Extract<PairingStep, { step: 'reauth' }>;

type PairingAuth = Pick<PasskeyAuth, 'signIn'>;
type PairingPasskeyWording = Pick<PasskeyWording, 'isCancellation' | 'explain'>;

/** Approving a bench that asked to pair, with a passkey, so it can collect its own key. */
export class BenchPairingFlow {
  private readonly pairing: BenchPairing;
  private readonly auth: PairingAuth;
  private readonly wording: BenchPairingWording;
  private readonly passkeyWording: PairingPasskeyWording;

  constructor(props: {
    pairing: BenchPairing;
    auth: PairingAuth;
    wording: BenchPairingWording;
    passkeyWording: PairingPasskeyWording;
  }) {
    this.pairing = props.pairing;
    this.auth = props.auth;
    this.wording = props.wording;
    this.passkeyWording = props.passkeyWording;
  }

  /** Looks the typed code up, which claims it for this person. A code that was already decided can't be approved. */
  async findCode(typed: string): Promise<PairingStep> {
    const code = typedPairingCodeSchema.safeParse(typed);
    if (!code.success) {
      return {
        step: 'code',
        error: code.error.issues[0]?.message ?? 'Enter the code.',
      };
    }
    try {
      const pairing = await this.pairing.lookup({ userCode: code.data });
      if (pairing.status !== 'pending') {
        return { step: 'code', error: this.wording.alreadyDecided };
      }
      return { step: 'review', pairing, error: null };
    } catch (cause) {
      return { step: 'code', error: this.wording.explain(cause) };
    }
  }

  /** Approves the bench as the person named it. A session too old to approve asks for a passkey sign-in, keeping the choice. */
  async approve(
    review: ReviewStep | ReauthStep,
    choice: BenchChoice,
  ): Promise<PairingStep> {
    const benchId = benchIdSchema.safeParse(choice.benchId);
    if (!benchId.success) {
      return {
        step: 'review',
        pairing: review.pairing,
        error: benchId.error.issues[0]?.message ?? 'Enter a bench ID.',
      };
    }
    const decided = {
      benchId: benchId.data,
      harnessUpdate: choice.harnessUpdate,
      tasks: choice.tasks,
    };
    try {
      await this.pairing.approve({
        userCode: review.pairing.userCode,
        ...decided,
      });
      return { step: 'approved', ...decided };
    } catch (cause) {
      if (BenchPairingFlow.isStale(cause)) {
        return {
          step: 'reauth',
          pairing: review.pairing,
          choice: decided,
          error: null,
        };
      }
      return {
        step: 'review',
        pairing: review.pairing,
        error: this.wording.explain(cause),
      };
    }
  }

  /** Signs in with a passkey, then approves what was waiting. A dismissed prompt keeps waiting without an error. */
  async reauthenticate(waiting: ReauthStep): Promise<PairingStep> {
    try {
      await this.auth.signIn({ autofill: false });
    } catch (cause) {
      return {
        ...waiting,
        error: this.passkeyWording.isCancellation(cause)
          ? null
          : this.passkeyWording.explain(cause),
      };
    }
    return this.approve(waiting, waiting.choice);
  }

  async deny(review: ReviewStep | ReauthStep): Promise<PairingStep> {
    try {
      await this.pairing.deny({ userCode: review.pairing.userCode });
      return { step: 'denied' };
    } catch (cause) {
      return {
        step: 'review',
        pairing: review.pairing,
        error: this.wording.explain(cause),
      };
    }
  }

  static start(): PairingStep {
    return { step: 'code', error: null };
  }

  private static isStale(cause: unknown): boolean {
    return (
      cause instanceof MissionControlError && cause.code === 'SESSION_NOT_FRESH'
    );
  }
}
