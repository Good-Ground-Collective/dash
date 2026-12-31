/** What taking in a report answers: `created`, or `duplicate` for one already stored, each with the report's id; or `invalid` with the reason and what to change, when nothing was stored. */
export type AgentReportIntakeResult =
  | { outcome: 'created' | 'duplicate'; reportId: string }
  | {
      outcome: 'invalid';
      reason: 'id-in-use' | 'report-limit';
      issues: { path: string; message: string }[];
    };
