import { randomUUID } from 'node:crypto';

import type {
  AgentReportDraft,
  AgentReportMessage,
} from '#src/agent-reports/contracts/agent-report.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The people, service accounts and tasks in the report tests: Ada owns every bench, and each bench ran one task. */
export const reportIds = {
  ada: '00000000-0000-4000-8000-0000000000e0',
  deskBench: '00000000-0000-4000-8000-0000000000f1',
  shelfBench: '00000000-0000-4000-8000-0000000000f2',
  /** A bench of `otherWorkspace`. */
  elsewhereBench: '00000000-0000-4000-8000-0000000000f3',
  /** A workspace other than the founding one. */
  otherWorkspace: '00000000-0000-4000-8000-0000000000d1',
  deskTask: '00000000-0000-4000-8000-0000000000a1',
  shelfTask: '00000000-0000-4000-8000-0000000000a2',
  elsewhereTask: '00000000-0000-4000-8000-0000000000a3',
} as const;

/** What is kept of the text of `messageWithNuls`. */
export const keptFromNuls = {
  sessionId: 'session\uFFFD-reports',
  agentId: 'sub\uFFFD-agent',
  agentType: 'explore\uFFFDr',
  repository: 'example/wid\uFFFDgets',
  sandbox: 'cont\uFFFDainer',
  dashHooksVersion: '1.2\uFFFD.3',
  area: 'sand\uFFFDbox',
  component: 'flight-rules:\uFFFDexecute-work',
  summary: 'The install\uFFFD takes ten minutes.\uFFFD',
  details: '\uFFFDEvery run downloads the same packages again.',
  workaround: 'Wai\uFFFDted.',
  suggestion: 'Cache the\uFFFD packages.',
} as const;

/** Builds the report envelopes and drafts the report tests share. */
export class AgentReportFixtures {
  static message(
    changes: Partial<AgentReportMessage['payload']> = {},
  ): AgentReportMessage {
    return {
      schemaVersion: '1.0',
      kind: 'agent.report',
      id: randomUUID(),
      emittedAt: '2026-12-05T10:00:00Z',
      payload: {
        sessionId: 'session-reports',
        harness: 'claude-code',
        kind: 'problem',
        area: 'sandbox',
        summary: 'The install takes ten minutes.',
        details: 'Every run downloads the same packages again.',
        ...changes,
      },
    };
  }

  /** A report with U+0000 in every text field whose schema lets it through. */
  static messageWithNuls(): AgentReportMessage {
    return AgentReportFixtures.message({
      sessionId: 'session\0-reports',
      agentId: 'sub\0-agent',
      agentType: 'explore\0r',
      repository: 'example/wid\0gets',
      taskId: `${reportIds.deskTask}\0`,
      sandbox: 'cont\0ainer',
      dashHooksVersion: '1.2\0.3',
      area: 'sand\0box',
      component: 'flight-rules:\0execute-work',
      summary: 'The install\0 takes ten minutes.\0',
      details: '\0Every run downloads the same packages again.',
      workaround: 'Wai\0ted.',
      suggestion: 'Cache the\0 packages.',
    });
  }

  /** A draft the desk bench sent to the founding workspace, naming no task, with `changes` laid over. */
  static draft(changes: Partial<AgentReportDraft> = {}): AgentReportDraft {
    return {
      id: randomUUID(),
      workspaceId: foundingWorkspaceId,
      reportedBy: reportIds.deskBench,
      claimedTaskId: null,
      reporterName: 'desk-bench',
      harness: 'claude-code',
      sessionId: 'session-reports',
      agentId: null,
      agentType: null,
      repository: 'example/widgets',
      kind: 'problem',
      area: 'sandbox',
      component: null,
      summary: 'The install takes ten minutes.',
      details: 'Every run downloads the same packages again.',
      workaround: null,
      suggestion: null,
      dashHooksVersion: null,
      benchName: 'Desk bench',
      daemonVersion: null,
      sandbox: null,
      writtenAt: new Date('2026-12-05T10:00:00Z'),
      ...changes,
    };
  }

  /** A draft the bench of the other workspace sent there. */
  static elsewhereDraft(
    changes: Partial<AgentReportDraft> = {},
  ): AgentReportDraft {
    return AgentReportFixtures.draft({
      workspaceId: reportIds.otherWorkspace,
      reportedBy: reportIds.elsewhereBench,
      ...changes,
    });
  }
}
