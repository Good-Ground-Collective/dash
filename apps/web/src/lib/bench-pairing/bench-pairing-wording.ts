import { MissionControlError } from '#lib/api/mission-control-error.ts';

const alreadyDecided = 'That code was already approved or denied.';

const messages: ReadonlyMap<string, string> = new Map([
  ['SESSION_NOT_FRESH', 'Confirm it’s you with a passkey to approve a bench.'],
  [
    'BENCH_PAIRING_CODE_UNKNOWN',
    'No bench is waiting with that code. Check it against the one on the bench, or run pair there again.',
  ],
  [
    'BENCH_PAIRING_CODE_EXPIRED',
    'That code has expired. Run pair on the bench for a new one.',
  ],
  ['BENCH_PAIRING_ALREADY_DECIDED', alreadyDecided],
  [
    'SERVICE_ACCOUNT_TAKEN',
    'Another person already has a bench with that ID. Pick a different one.',
  ],
]);

/** What the pairing page says about a code, a bench and what went wrong. */
export interface BenchPairingWording {
  /** For a code that was looked up after someone approved or denied it. */
  readonly alreadyDecided: string;
  /** A sentence for the person, from Mission Control's error code or message. */
  explain(cause: unknown): string;
  /** A warning that approving replaces `benchId`'s key, or `null` when it isn't paired yet. */
  consequence(props: {
    benchId: string;
    pairedBenchIds: readonly string[];
  }): string | null;
}

/** The pairing page's wording in US English. */
export class EnglishBenchPairingWording implements BenchPairingWording {
  readonly alreadyDecided = alreadyDecided;

  explain(cause: unknown): string {
    if (!(cause instanceof MissionControlError)) {
      return 'Something went wrong. Try again.';
    }
    return messages.get(cause.code) ?? cause.message;
  }

  consequence(props: {
    benchId: string;
    pairedBenchIds: readonly string[];
  }): string | null {
    const benchId = props.benchId.trim();
    if (!props.pairedBenchIds.includes(benchId)) return null;
    return `“${benchId}” is already paired. Approving replaces its key, and the old key stops working at once.`;
  }
}

export const benchPairingWording: BenchPairingWording =
  new EnglishBenchPairingWording();
