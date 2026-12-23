import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';

const reportedBenchCapabilitiesPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
});

/** The kinds of work a bench's daemon says it can run. */
export interface ReportedCapabilities {
  chat: boolean;
  /** Tasks that run as an agent, with that agent's credentials. */
  agents: boolean;
}

export interface BenchCapabilities {
  /** What the bench's daemon said in its latest `bench.info`. A bench that never reported, or reported without saying, can do neither. `benchId` is the bench's service account id. */
  of(props: { benchId: string }): Promise<ReportedCapabilities>;
}

/** Offers a bench only the work it said it can run, so a daemon older than chat or agents never sees either. */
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
        : await this.states.find({ benchId: principal.benchId });
    const reported = state?.info?.tasks;
    return { chat: reported?.chat === true, agents: reported?.agents === true };
  }
}
