import { AgentSessionRows, type StubAgentRow } from './agent-session-rows.ts';

/** Sessions placed on the benches Mission Control reports, so Home's Benches card has agents to count. */
export class BenchAgentScenarios {
  /** Two live sessions and a finished one on `studio-mac`, and one on a bench that no longer exists. */
  static onBenches(): StubAgentRow[] {
    const { row } = AgentSessionRows;
    return [
      row({
        sessionId: 'session-mac-1',
        agentId: null,
        status: 'working',
        minutesAgo: 2,
        reporterName: 'studio-mac-hooks',
        benchId: 'studio-mac',
        summary: 'Reviewing the relay tests',
      }),
      row({
        sessionId: 'session-mac-2',
        agentId: null,
        status: 'working',
        minutesAgo: 4,
        reporterName: 'studio-mac-hooks',
        benchId: 'studio-mac',
        harness: 'codex',
        summary: 'Drafting the changelog',
      }),
      row({
        sessionId: 'session-mac-done',
        agentId: null,
        status: 'complete',
        minutesAgo: 9,
        reporterName: 'studio-mac-hooks',
        benchId: 'studio-mac',
        summary: 'Finished the migration',
      }),
      row({
        sessionId: 'session-gone-1',
        agentId: null,
        status: 'working',
        minutesAgo: 5,
        reporterName: 'retired-hooks',
        benchId: 'retired-bench',
        summary: 'Still reporting from a bench that left',
      }),
    ];
  }
}
