import type {
  ReportIssueInput,
  ReportIssueOutput,
} from '@good-ground-collective/agentic-communication-standards';

import {
  type ToolArguments,
  toolArgumentsSchema,
} from '#src/services/tool-server/tool-input/tool-arguments.js';
import type { ToolReply } from '#src/services/tool-server/tool-replies.js';

/** What a hook adds to a `report_issue` call, beside what the model gave. */
export type HookedReportInput = Partial<ReportIssueInput> & {
  sessionId?: string;
  agentId?: string;
  agentType?: string;
  cwd?: string;
};

/** Calls of `report_issue`. */
export class ReportFixtures {
  static readonly SESSION = 'session-a';

  /** The call as the tool server hands it to a tool: JSON only. */
  static args(call: HookedReportInput): ToolArguments {
    return toolArgumentsSchema.parse(call);
  }

  /** The `reportId` of a reply that carries a result. */
  static reportIdOf(reply: ToolReply<ReportIssueOutput>): string {
    if (!('structuredContent' in reply)) {
      throw new Error('The reply is an error, so it has no reportId');
    }
    return reply.structuredContent.reportId;
  }

  static problem(extra: HookedReportInput = {}): HookedReportInput {
    return {
      kind: 'problem',
      area: 'sandbox',
      summary: 'The install takes ten minutes.',
      details: 'pnpm install downloads every package on each run.',
      sessionId: ReportFixtures.SESSION,
      ...extra,
    };
  }
}
