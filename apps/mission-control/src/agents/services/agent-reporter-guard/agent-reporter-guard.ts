import { AgentMismatchError } from '#src/agents/errors.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { ServiceCallerRefusedError } from '#src/auth/errors.ts';

/** Decides which name a key may report as. */
export class AgentReporterGuard {
  /** Throws `AgentMismatchError` when an agent key reports as a name other than its own, and `ServiceCallerRefusedError` for a service key, which is no agent. A bench key may report any name. */
  static check(props: { caller: AgentCaller; reporterName: string }): void {
    const { account } = props.caller;
    if (account.kind === 'service') {
      throw new ServiceCallerRefusedError();
    }
    if (account.kind === 'agent' && account.agentName !== props.reporterName) {
      throw new AgentMismatchError({
        own: account.agentName,
        named: props.reporterName,
      });
    }
  }
}
