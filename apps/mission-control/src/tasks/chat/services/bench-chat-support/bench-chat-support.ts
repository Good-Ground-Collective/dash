import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';

const reportedBenchChatSupportPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
});

export interface BenchChatSupport {
  /** Whether the bench's daemon said in its latest `bench.info` that it runs chats. A bench that never reported, or reported without saying, does not. `benchId` is the bench's service account id. */
  supports(props: { benchId: string }): Promise<boolean>;
}

/** Offers chats only to a bench that said it can run them, so a daemon older than chat never sees one. */
export class ReportedBenchChatSupport implements BenchChatSupport {
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly states: Pick<BenchStateRepository, 'find'>;

  constructor(props: z.input<typeof reportedBenchChatSupportPropsSchema>) {
    const parsed = reportedBenchChatSupportPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.states = parsed.states;
  }

  async supports(props: { benchId: string }): Promise<boolean> {
    const principal = await this.principals.find({ id: props.benchId });
    if (principal?.benchId == null) {
      return false;
    }
    const state = await this.states.find({ benchId: principal.benchId });
    return state?.info?.tasks?.chat === true;
  }
}
