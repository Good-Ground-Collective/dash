import {
  type AgentReport,
  reportIssue,
  type ReportIssueOutput,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { DeliveryRelay } from '#src/services/delivery-relay/delivery-relay.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { FileMailboxWriter } from '#src/services/mailbox-writer/mailbox-writer.js';
import { FilePackageVersion } from '#src/services/package-version/package-version.js';
import { NoteVerdictWaiter } from '#src/services/tool-server/remember/note-verdict-waiter.js';
import type { NoteVerdict } from '#src/services/tool-server/remember/note-verdict.js';
import { IssueReport } from '#src/services/tool-server/report-issue/issue-report.js';
import {
  type ReportIssueCall,
  reportIssueCallSchema,
} from '#src/services/tool-server/report-issue/report-issue-call.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

export const reportIssueToolPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
  waitLimitMs: z
    .int()
    .nonnegative()
    .default(10_000)
    .describe(
      "How long a call waits for Dash's verdict before it reports the report as queued.",
    ),
});

export type ReportIssueToolProps = z.input<typeof reportIssueToolPropsSchema>;

const inputProblems = new ToolInputProblems({ schema: reportIssueCallSchema });

/**
 * `report_issue`: files a problem or a suggested improvement from any session, with or without a
 * mission or a task. It adds what is known about the session, writes the report to the session's
 * outbox, starts the relay and waits up to the limit to learn whether Dash took it. A call with
 * invalid input writes nothing. Once the report is written, nothing that goes wrong afterwards
 * fails the call: the agent would report the issue again. The reply then says it is queued.
 * The package version is read when the tool is built, since the install can be replaced while
 * the server runs.
 */
export class ReportIssueTool {
  private readonly config: ToolServerConfig;
  private readonly log: HookLog;
  private readonly waitLimitMs: number;
  private readonly dashHooksVersion: string | undefined;
  private readonly guard: ToolCallGuard;
  private readonly relay: DeliveryRelay;
  private readonly writer = new FileMailboxWriter();
  private readonly waiter = new NoteVerdictWaiter();

  constructor(props: ReportIssueToolProps) {
    const valid = reportIssueToolPropsSchema.parse(props);

    this.config = valid.config;
    this.log = valid.log;
    this.waitLimitMs = valid.waitLimitMs;
    this.dashHooksVersion = new FilePackageVersion().read();
    this.guard = new ToolCallGuard({ log: valid.log });
    this.relay = new DeliveryRelay({
      config: valid.config.hooks,
      environment: valid.config.environment,
      log: valid.log,
      event: 'mcp-relay',
    });
  }

  async call(
    args: ToolArguments,
    signal: AbortSignal | undefined,
  ): Promise<ToolReply<ReportIssueOutput>> {
    return this.guard.run({
      tool: reportIssue.name,
      work: async () => {
        const parsed = reportIssueCallSchema.safeParse(args);

        if (!parsed.success) {
          return ToolReplies.refusal({
            tool: reportIssue.name,
            problems: inputProblems.in(args),
          });
        }

        return this.send({ report: this.report(parsed.data), signal });
      },
    });
  }

  private report(call: ReportIssueCall): AgentReport {
    const sessionId = this.config.sessionFor(call.sessionId);

    if (sessionId === undefined) {
      throw new UnknownSessionError();
    }

    return IssueReport.envelope({
      call,
      now: new Date(),
      filing: {
        sessionId,
        repository: WorkspaceProbe.describe(call.cwd)?.repository,
        taskId: this.config.hooks.taskId,
        sandbox: this.config.hooks.sandbox,
        dashHooksVersion: this.dashHooksVersion,
      },
    });
  }

  /** Writes the report to the outbox, then reports what became of it. */
  private async send(props: {
    report: AgentReport;
    signal: AbortSignal | undefined;
  }): Promise<ToolReply<ReportIssueOutput>> {
    const { report, signal } = props;
    const mailbox = new SessionMailbox({
      root: this.config.hooks.mailboxRoot,
      sessionId: report.payload.sessionId,
    });
    const outboxFile = await this.writer.publish({
      mailbox,
      envelope: report,
    });

    try {
      const verdict = await this.verdict({
        mailbox,
        noteId: report.id,
        outboxFile,
        signal,
      });

      return ReportIssueTool.reply({ reportId: report.id, verdict });
    } catch (cause) {
      this.log.failure({ event: reportIssue.name, cause, now: new Date() });

      return ReportIssueTool.reply({
        reportId: report.id,
        verdict: { status: 'queued' },
      });
    }
  }

  private async verdict(props: {
    mailbox: SessionMailbox;
    noteId: string;
    outboxFile: string;
    signal: AbortSignal | undefined;
  }): Promise<NoteVerdict> {
    if ((await this.relay.start()) !== undefined) {
      return { status: 'queued' };
    }

    return this.waiter.wait({ ...props, timeoutMs: this.waitLimitMs });
  }

  private static reply(props: {
    reportId: string;
    verdict: NoteVerdict;
  }): ToolReply<ReportIssueOutput> {
    const { reportId, verdict } = props;

    if (verdict.status === 'refused') {
      const output: ReportIssueOutput = { ...verdict, reportId };

      return ToolReplies.ok({
        text: `Dash refused the report: ${verdict.reason}. ${verdict.issues.join(' ')}\n${JSON.stringify(output)}`,
        output,
      });
    }

    const output: ReportIssueOutput = { status: verdict.status, reportId };

    return ToolReplies.ok({
      text:
        verdict.status === 'saved'
          ? `The report is saved as ${reportId}. Carry on with your work.`
          : `The report ${reportId} is queued: Dash has not taken it yet. It is not saved, and it may still be refused. Do not send it again; carry on with your work.`,
      output,
    });
  }
}
