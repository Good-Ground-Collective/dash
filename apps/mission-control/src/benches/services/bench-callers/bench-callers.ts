import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { BenchMismatchError } from '#src/benches/errors.ts';

/** What a bench's own key may do for itself. */
export class BenchCallers {
  /** Rejects with `BenchMismatchError` unless the caller is the key of bench `benchId`: another bench's key and any agent key are refused. */
  static checkIsBench(props: { caller: AgentCaller; benchId: string }): void {
    const { account } = props.caller;
    if (account.kind !== 'bench' || account.benchId !== props.benchId) {
      throw new BenchMismatchError({ named: props.benchId });
    }
  }

  /** Rejects with `BenchMismatchError` unless the caller is the key of the bench whose service account is `benchId`. Task routes name a bench by that account's id, not by the name it reports under. */
  static checkIsBenchAccount(props: {
    caller: AgentCaller;
    benchId: string;
  }): void {
    if (
      props.caller.account.kind !== 'bench' ||
      props.caller.principalId !== props.benchId
    ) {
      throw new BenchMismatchError({ named: props.benchId });
    }
  }
}
