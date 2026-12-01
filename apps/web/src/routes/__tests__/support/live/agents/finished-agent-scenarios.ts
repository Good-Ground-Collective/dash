import { AgentSessionRows, type StubAgentRow } from './agent-session-rows.ts';

const completed = [
  ['session-docs-1', 15, 'docs-bot', 'studio-mini', 'claude-code'],
  ['session-docs-2', 90, 'release-bot', 'studio-mini', 'claude-code'],
  ['session-docs-3', 300, 'lint-bot', 'studio-mini', 'claude-code'],
  ['session-docs-4', 600, 'type-bot', 'studio-mini', 'claude-code'],
  ['session-triage-1', 200, 'cloud-1', 'cloud-1', 'codex'],
  ['session-triage-2', 400, 'cloud-1', 'cloud-1', 'codex'],
  ['session-over-a-day', 26 * 60, 'old-bot', 'cloud-1', 'claude-code'],
] as const;

const unfinished = [
  ['session-failed-1', 'failed', 'live', 10, 'broken-bot'],
  ['session-errored-1', 'error', 'live', 12, 'crashed-bot'],
  ['session-silent-1', 'working', 'lost', 50, 'silent-bot'],
] as const;

/** The sessions behind Since yesterday's Finished agent sessions group. */
export class FinishedAgentScenarios {
  /** Six sessions that completed in the last day on two benches, one that completed over a day ago, and three that failed, errored or went silent, so only the first six count as finished. */
  static rows(): StubAgentRow[] {
    return [
      ...completed.map(
        ([sessionId, minutesAgo, reporterName, benchId, harness]) =>
          AgentSessionRows.row({
            sessionId,
            agentId: null,
            status: 'complete',
            minutesAgo,
            reporterName,
            benchId,
            harness,
          }),
      ),
      ...unfinished.map(
        ([sessionId, status, liveness, minutesAgo, reporterName]) =>
          AgentSessionRows.row({
            sessionId,
            agentId: null,
            status,
            liveness,
            minutesAgo,
            reporterName,
          }),
      ),
    ];
  }
}
