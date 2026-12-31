import { z } from 'zod';

import {
  type AgentReportRepository,
  DrizzleAgentReportRepository,
} from '#src/agent-reports/repositories/agent-reports/agent-report-repository.ts';
import {
  type AgentReportIntake,
  StoredAgentReportIntake,
} from '#src/agent-reports/services/agent-report-intake/agent-report-intake.ts';
import {
  type BenchStateRepository,
  DrizzleBenchStateRepository,
} from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const agentReportsModulePropsSchema = z.object({
  reports: z.custom<AgentReportRepository>(),
  benchStates: z.custom<Pick<BenchStateRepository, 'find'>>(),
});

/**
 * What agents report about what they work with: the problems they hit and the improvements they
 * suggest, filed by workspace for the people who maintain those things. `intake` takes them in
 * from the mailbox, refusing a session's report past its limit. Reports are not mission memory:
 * they are never recalled into a session, announce nothing and put nothing in Needs you.
 */
export class AgentReportsModule {
  readonly intake: AgentReportIntake;

  constructor(input: z.input<typeof agentReportsModulePropsSchema>) {
    const props = agentReportsModulePropsSchema.parse(input);
    this.intake = new StoredAgentReportIntake({
      reports: props.reports,
      benchStates: props.benchStates,
    });
  }

  /** Wires the module from what the composition root already holds. Reports are stored in `database`, and benches are read from it. */
  static on(props: { database: Database }): AgentReportsModule {
    const { database } = props;
    return new AgentReportsModule({
      reports: new DrizzleAgentReportRepository({ database }),
      benchStates: new DrizzleBenchStateRepository({ database }),
    });
  }
}
