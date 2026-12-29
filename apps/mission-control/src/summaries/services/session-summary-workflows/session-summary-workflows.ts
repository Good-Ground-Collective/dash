import { DBOS, Debouncer } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { SessionSummaryRequests } from '#src/agents/services/session-summary-requests/session-summary-requests.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { summaryLimits } from '#src/summaries/definitions/summary-limits/summary-limits.ts';
import {
  SummaryRunOutsideWorkflowError,
  SummaryWorkflowsNotRegisteredError,
} from '#src/summaries/errors.ts';
import type { SummarySettingsRepository } from '#src/summaries/repositories/summary-settings/summary-settings-repository.ts';
import type { SummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';
import type { SummaryOutcome } from '#src/summaries/contracts/summary-outcome.ts';
import type { SessionSummarizer } from '#src/summaries/services/session-summarizer/session-summarizer.ts';
import type { SummaryBudget } from '#src/summaries/services/summary-budget/summary-budget.ts';
import { SummaryInput } from '#src/summaries/services/summary-input/summary-input.ts';
import { SummaryWriteAttempt } from '#src/summaries/services/summary-write-attempt/summary-write-attempt.ts';

const queueName = 'session-summary';
const summariseWorkflowName = 'sessionSummarise';
const maxDebounceMilliseconds = 5 * 60 * 1000;

const sessionSummaryGenerationPropsSchema = z.object({
  summarizer: z.custom<SessionSummarizer>(),
  budget: z.custom<SummaryBudget>(),
});

const sessionSummaryWorkflowsPropsSchema = z.object({
  sessions:
    z.custom<Pick<AgentSessionRepository, 'findOwn' | 'saveShortSummary'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  settings: z.custom<SummarySettingsRepository>(),
  spend: z.custom<Pick<SummarySpendRepository, 'record'>>(),
  liveEvents: z.custom<LiveEvents>(),
  generation: sessionSummaryGenerationPropsSchema.nullable(),
  debounceSeconds: z
    .number()
    .nonnegative()
    .default(summaryLimits.debounceSeconds),
  attempts: z
    .object({
      max: z.int().positive(),
      intervalSeconds: z.number().nonnegative(),
      backoffRate: z.number().positive(),
    })
    .default({ ...summaryLimits.attempts }),
});

type Generation = z.output<typeof sessionSummaryGenerationPropsSchema>;
type SummariseWorkflow = (
  reportedBy: string,
  sessionId: string,
  workspaceId: string | undefined,
) => Promise<void>;

/**
 * Durable session summaries, written off the heartbeat's path. A finished turn is queued
 * under its session's key and waits out the debounce, so a session that finishes several turns
 * in a row is summarised once, from its newest message. One queue takes a summary at a time,
 * which keeps the monthly budget check honest. A summary is written only for a person who
 * turned summaries on and only while the budget has room. The model call is tried a bounded
 * number of times and then given up on; the session keeps the agent's own words either way.
 * Without a configured summarizer nothing is queued.
 */
export class DbosSessionSummaryWorkflows
  implements SessionSummaryRequests, WorkflowModule
{
  private readonly sessions: Pick<
    AgentSessionRepository,
    'findOwn' | 'saveShortSummary'
  >;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly settings: SummarySettingsRepository;
  private readonly spend: Pick<SummarySpendRepository, 'record'>;
  private readonly liveEvents: LiveEvents;
  private readonly generation: Generation | null;
  private readonly debounceSeconds: number;
  private readonly attempts: z.output<
    typeof sessionSummaryWorkflowsPropsSchema
  >['attempts'];
  private registered: {
    summarise: SummariseWorkflow;
    debouncer: Debouncer<[string, string, string | undefined], void>;
  } | null = null;

  constructor(props: z.input<typeof sessionSummaryWorkflowsPropsSchema>) {
    const parsed = sessionSummaryWorkflowsPropsSchema.parse(props);
    this.sessions = parsed.sessions;
    this.principals = parsed.principals;
    this.settings = parsed.settings;
    this.spend = parsed.spend;
    this.liveEvents = parsed.liveEvents;
    this.generation = parsed.generation;
    this.debounceSeconds = parsed.debounceSeconds;
    this.attempts = parsed.attempts;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new SummaryWorkflowsNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, {
      workerConcurrency: 1,
      globalConcurrency: 1,
    });
  }

  registerWorkflows(): void {
    const summarise = DBOS.registerWorkflow(
      async (
        reportedBy: string,
        sessionId: string,
        workspaceId: string | undefined,
      ) => this.summarise({ reportedBy, sessionId, workspaceId }),
      { name: summariseWorkflowName },
    );
    this.registered = {
      summarise,
      debouncer: new Debouncer({
        workflow: summarise,
        startWorkflowParams: { queueName },
        debounceTimeoutMs: maxDebounceMilliseconds,
      }),
    };
  }

  async request(props: { state: AgentSessionState }): Promise<void> {
    if (this.generation === null) {
      return;
    }
    if (this.registered === null) {
      throw new SummaryWorkflowsNotRegisteredError();
    }
    const { reportedBy, sessionId, workspaceId } = props.state;
    await this.registered.debouncer.debounce(
      `summary-${reportedBy}-${sessionId}`,
      this.debounceSeconds * 1000,
      reportedBy,
      sessionId,
      workspaceId,
    );
  }

  private async summarise(props: {
    reportedBy: string;
    sessionId: string;
    workspaceId: string | undefined;
  }): Promise<void> {
    const generation = this.generation;
    if (generation === null) {
      return;
    }
    if (DBOS.workflowID === undefined) {
      throw new SummaryRunOutsideWorkflowError();
    }

    const workspaceId = props.workspaceId ?? (await this.workspaceOf(props));
    if (workspaceId === null) {
      return;
    }
    const session = { ...props, workspaceId };

    const due = await this.dueSummary({ ...session, generation });
    if (due === null) {
      return;
    }

    const outcome = await SummaryWriteAttempt.runAsStep({
      summarizer: generation.summarizer,
      input: due.input,
      step: {
        name: 'sessionSummaryWrite',
        maxAttempts: this.attempts.max,
        intervalSeconds: this.attempts.intervalSeconds,
        backoffRate: this.attempts.backoffRate,
      },
    });
    await this.keep({ ...session, ...due, outcome });
  }

  /** The reporting account's workspace, for a run queued without one. `null` when it has none. */
  private async workspaceOf(props: {
    reportedBy: string;
  }): Promise<string | null> {
    return DBOS.runStep(
      async () =>
        (await this.principals.find({ id: props.reportedBy }))?.workspaceId ??
        null,
      { name: 'sessionSummaryWorkspace' },
    );
  }

  /** What to summarise and for whom, or `null` when there is nothing to do: the session has no message, or already has a summary of it, or its owner has summaries off, or the month's budget has no room. */
  private async dueSummary(props: {
    reportedBy: string;
    sessionId: string;
    workspaceId: string;
    generation: Generation;
  }): Promise<{ message: string; input: string; userId: string } | null> {
    const state = await DBOS.runStep(() => this.sessions.findOwn(props), {
      name: 'sessionSummarySession',
    });
    if (
      state === null ||
      state.summary === null ||
      state.shortSummary !== null
    ) {
      return null;
    }
    const input = SummaryInput.of(state.summary);
    if (input === null) {
      return null;
    }

    const userId = await DBOS.runStep(
      async () =>
        (await this.principals.find({ id: props.reportedBy }))?.ownerUserId ??
        null,
      { name: 'sessionSummaryOwner' },
    );
    if (userId === null || !(await this.enabledFor(userId))) {
      return null;
    }

    const startedAt = new Date(await DBOS.now());
    const standing = await DBOS.runStep(
      () =>
        props.generation.budget.standing({
          now: startedAt,
          workspaceId: props.workspaceId,
        }),
      { name: 'sessionSummaryBudget' },
    );
    return standing.reached ? null : { message: state.summary, input, userId };
  }

  /** Meters what the attempt cost, then, for a summary that was written, keeps it beside the message it summarises and tells the workspace. */
  private async keep(props: {
    reportedBy: string;
    sessionId: string;
    workspaceId: string;
    message: string;
    userId: string;
    outcome: SummaryOutcome;
  }): Promise<void> {
    const { outcome, userId } = props;
    const spentAt = new Date(await DBOS.now());
    await DBOS.runStep(
      () =>
        this.spend.record(
          outcome.status === 'written'
            ? {
                workspaceId: props.workspaceId,
                userId,
                status: 'written',
                spentAt,
                ...outcome.written,
              }
            : {
                workspaceId: props.workspaceId,
                userId,
                status: 'failed',
                spentAt,
                ...outcome.failure,
              },
        ),
      { name: 'sessionSummarySpend' },
    );
    if (outcome.status === 'failed') {
      return;
    }

    const saved = await DBOS.runStep(
      () =>
        this.sessions.saveShortSummary({
          workspaceId: props.workspaceId,
          reportedBy: props.reportedBy,
          sessionId: props.sessionId,
          source: props.message,
          text: outcome.written.text,
        }),
      { name: 'sessionSummarySave' },
    );
    if (saved !== null) {
      this.liveEvents.publish({
        type: 'agent.session.updated',
        audience: { kind: 'workspace', workspaceId: saved.workspaceId },
        data: z.json().parse(saved),
      });
    }
  }

  private async enabledFor(userId: string): Promise<boolean> {
    return DBOS.runStep(() => this.settings.enabled({ userId }), {
      name: 'sessionSummarySetting',
    });
  }
}
