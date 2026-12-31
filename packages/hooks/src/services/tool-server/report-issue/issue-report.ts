import {
  agentReport,
  type AgentReport,
} from '@good-ground-collective/agentic-communication-standards';

import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';
import type { ReportFiling } from '#src/services/tool-server/report-issue/report-filing.js';
import type { ReportIssueCall } from '#src/services/tool-server/report-issue/report-issue-call.js';

const repositoryName = agentReport.payload.pick({ repository: true });

/** Builds the `agent.report` envelope of a `report_issue` call. */
export class IssueReport {
  /**
   * The harness is always `claude-code`, the only one that starts this tool server. A repository
   * name the message can't hold, as some remote addresses give, is left out so the report is
   * still filed. The call's working folder is not carried.
   */
  static envelope(props: {
    call: ReportIssueCall;
    filing: ReportFiling;
    now: Date;
  }): AgentReport {
    const { call, filing, now } = props;

    return agentReport.schema.parse({
      schemaVersion: agentReport.version,
      kind: agentReport.kind,
      id: OrderedEnvelopeId.at(now.getTime()),
      emittedAt: now.toISOString(),
      payload: {
        sessionId: filing.sessionId,
        harness: 'claude-code',
        agentId: call.agentId,
        agentType: call.agentType,
        repository: repositoryName.safeParse({ repository: filing.repository })
          .data?.repository,
        taskId: filing.taskId,
        sandbox: filing.sandbox,
        dashHooksVersion: filing.dashHooksVersion,
        kind: call.kind,
        area: call.area,
        component: call.component,
        summary: call.summary,
        details: call.details,
        workaround: call.workaround,
        suggestion: call.suggestion,
      },
    });
  }
}
