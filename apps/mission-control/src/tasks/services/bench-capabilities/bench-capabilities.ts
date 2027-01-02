import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { ReportedCapabilities } from '#src/tasks/services/bench-capabilities/reported-capabilities.ts';

const reportedBenchCapabilitiesPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
});

export interface BenchCapabilities {
  /** What the bench's daemon said in its latest `bench.info`. A bench that never reported, or reported without saying, can do none of them, takes no chat settings, and has no known `os` unless it reported one. `benchId` is the bench's service account id. */
  of(props: { benchId: string }): Promise<ReportedCapabilities>;
}

/** Offers a bench only the work it said it can run, so a daemon older than chat, agents or personal work never sees them. */
export class ReportedBenchCapabilities implements BenchCapabilities {
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly states: Pick<BenchStateRepository, 'find'>;

  constructor(props: z.input<typeof reportedBenchCapabilitiesPropsSchema>) {
    const parsed = reportedBenchCapabilitiesPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.states = parsed.states;
  }

  async of(props: { benchId: string }): Promise<ReportedCapabilities> {
    const principal = await this.principals.find({ id: props.benchId });
    const state =
      principal?.benchId == null
        ? null
        : await this.states.find({
            workspaceId: principal.workspaceId,
            benchId: principal.benchId,
          });
    return ReportedBenchCapabilities.reportedIn(state);
  }

  /** What a held bench state says the daemon reported in its latest `bench.info`. A bench with no state, that never reported, or that reported without saying, can do none of the work, takes no chat settings, and has no known `os` unless it reported one. */
  static reportedIn(state: BenchState | null): ReportedCapabilities {
    const reported = state?.info?.tasks;
    return {
      chat: reported?.chat === true,
      agents: reported?.agents === true,
      personal: reported?.personal === true,
      chatSettings: reported?.chatSettings === true,
      os: state?.info?.os?.name ?? null,
    };
  }
}
