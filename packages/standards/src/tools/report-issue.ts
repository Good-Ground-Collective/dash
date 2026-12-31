import { z } from 'zod';

import {
  refusalIssues,
  refusalReason,
} from '#src/contracts/mission-memory/refused-note.js';
import { agentReport } from '#src/messages/agent/agent-report.js';
import { ToolDefinition } from '#src/tools/tool-definition.js';

/** The states of a `report_issue` call: the report is stored, Mission Control refused it, or it waits for a connection. */
export const reportIssueStatuses = ['saved', 'refused', 'queued'] as const;

/** Reports a problem or suggests an improvement, without stopping the work. The hook adds the session, the agent and where they run. */
export const reportIssue = new ToolDefinition({
  name: 'report_issue',
  version: '1.0',
  input: agentReport.payload.pick({
    kind: true,
    area: true,
    component: true,
    summary: true,
    details: true,
    workaround: true,
    suggestion: true,
  }),
  output: z.object({
    status: z
      .enum(reportIssueStatuses)
      .describe(
        '`saved` when the report is stored. `refused` when Mission Control would not take it, with the `reason`. `queued` when it waits to be sent.',
      ),
    reportId: z.uuid().describe('The id the report has, or would have had.'),
    reason: refusalReason
      .optional()
      .describe(
        'Set when `status` is `refused`; why Mission Control refused the report.',
      ),
    issues: refusalIssues
      .optional()
      .describe(
        'Set when `status` is `refused`; every problem found in the report.',
      ),
  }),
});

export type ReportIssueInput = z.input<typeof reportIssue.input>;

export type ReportIssueOutput = z.infer<typeof reportIssue.output>;
