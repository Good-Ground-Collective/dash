import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-items/needs-you-item-asks.ts';
import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import type {
  MailboxAnswer,
  MailboxItem,
  MailboxQuestion,
  MailboxResult,
} from '#src/questions/contracts/mailbox-batch.ts';
import { QuestionClosedEvent } from '#src/questions/contracts/question-closed-event.ts';
import type { AgentQuestionClosingRepository } from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { AgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';

const publishingAgentQuestionIngestPropsSchema = z.object({
  intake: z.custom<AgentQuestionIntakeRepository>(),
  closing: z.custom<AgentQuestionClosingRepository>(),
  questions:
    z.custom<Pick<AgentQuestionRepository, 'listOpenForNeedsYouItem'>>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

export interface AgentQuestionIngest {
  /** Takes in each valid envelope in order and answers one result per envelope. The caller check applies to the whole batch. A question already stored is a duplicate and announces nothing. An `agent.answer` closes the caller's open question and is `created`; for a question already closed it is a `duplicate`, and for one that does not exist or is another principal's it is `invalid`, the same either way. */
  ingest(props: {
    caller: AgentCaller;
    reporterName: string;
    items: MailboxItem[];
  }): Promise<MailboxResult[]>;
}

/** Closes a question the agent reports ended in the terminal and announces it once the close has committed: `needs-you.resolved` for the item it settled and `question.closed` for the card. Announces each new question as `needs-you.opened` for the item that asks the person, to the owner of the reporting account, once the question has committed. The push bridge sends one push per item, so a question that reuses the item a heartbeat opened announces that item again, now with every open question as `asks`, and is not pushed twice. A question that finds a lost-session item holding its session's slot resolves it as `resumed`, announced as `needs-you.resolved` before the new item's `needs-you.opened`. */
export class PublishingAgentQuestionIngest implements AgentQuestionIngest {
  private readonly intake: AgentQuestionIntakeRepository;
  private readonly closing: AgentQuestionClosingRepository;
  private readonly questions: Pick<
    AgentQuestionRepository,
    'listOpenForNeedsYouItem'
  >;
  private readonly liveEvents: LiveEvents;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof publishingAgentQuestionIngestPropsSchema>) {
    const parsed = publishingAgentQuestionIngestPropsSchema.parse(props);
    this.intake = parsed.intake;
    this.closing = parsed.closing;
    this.questions = parsed.questions;
    this.liveEvents = parsed.liveEvents;
    this.principals = parsed.principals;
  }

  async ingest(props: {
    caller: AgentCaller;
    reporterName: string;
    items: MailboxItem[];
  }): Promise<MailboxResult[]> {
    AgentReporterGuard.check(props);

    const results: MailboxResult[] = [];
    for (const item of props.items) {
      results.push(
        await this.handle({ principalId: props.caller.principalId, item }),
      );
    }
    return results;
  }

  private async handle(props: {
    principalId: string;
    item: MailboxItem;
  }): Promise<MailboxResult> {
    const { principalId, item } = props;
    if (!item.valid) {
      return { outcome: 'invalid', reason: item.reason, issues: item.issues };
    }
    return item.kind === 'question'
      ? this.store({ principalId, message: item.message })
      : this.close({ principalId, message: item.message });
  }

  private async close(props: {
    principalId: string;
    message: MailboxAnswer;
  }): Promise<MailboxResult> {
    const { questionId } = props.message.payload;
    const closed = await this.closing.closeFromTerminal({
      principalId: props.principalId,
      answer: props.message,
    });

    if (closed.kind === 'not_found') {
      return { outcome: 'invalid', reason: 'unknown-question', issues: [] };
    }
    if (closed.kind === 'already_closed') {
      return { outcome: 'duplicate', questionId };
    }

    await this.announceClosed({
      principalId: props.principalId,
      closed,
      message: props.message,
    });
    return { outcome: 'created', questionId };
  }

  private async announceClosed(props: {
    principalId: string;
    closed: Extract<AgentQuestionClosingResult, { kind: 'closed' }>;
    message: MailboxAnswer;
  }): Promise<void> {
    const { closed, message } = props;
    try {
      const principal = await this.principals.find({ id: props.principalId });
      if (principal?.ownerUserId == null) {
        return;
      }
      const userId = principal.ownerUserId;
      if (closed.item !== null) {
        this.liveEvents.publish({
          type: 'needs-you.resolved',
          audience: { kind: 'person', userId },
          data: z.json().parse(closed.item),
        });
      }
      this.liveEvents.publish(
        QuestionClosedEvent.of({
          userId,
          questionId: closed.question.id,
          sessionId: closed.question.sessionId,
          needsYouItemId: closed.question.needsYouItemId,
          outcome: message.payload.outcome,
          answeredIn: 'terminal',
          reason:
            message.payload.outcome === 'withdrawn'
              ? (message.payload.reason ?? null)
              : null,
        }),
      );
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a committed agent question close: ${String(error)}`,
      );
    }
  }

  private async store(props: {
    principalId: string;
    message: MailboxQuestion;
  }): Promise<MailboxResult> {
    const taken = await this.intake.intake(props);

    if (taken.kind === 'held_by_other_principal') {
      return { outcome: 'invalid', reason: 'id-in-use', issues: [] };
    }
    if (taken.kind === 'existing') {
      return { outcome: 'duplicate', questionId: taken.question.id };
    }

    if (taken.item !== null || taken.resolved.length > 0) {
      await this.announce({
        principalId: props.principalId,
        item: taken.item,
        resolved: taken.resolved,
      });
    }
    return { outcome: 'created', questionId: taken.question.id };
  }

  private async announce(props: {
    principalId: string;
    item: AgentNeedsYouItem | null;
    resolved: AgentNeedsYouItem[];
  }): Promise<void> {
    try {
      const principal = await this.principals.find({ id: props.principalId });
      if (principal?.ownerUserId == null) {
        return;
      }
      const audience = {
        kind: 'person',
        userId: principal.ownerUserId,
      } as const;
      for (const stale of props.resolved) {
        this.liveEvents.publish({
          type: 'needs-you.resolved',
          audience,
          data: z.json().parse(stale),
        });
      }
      if (props.item === null) {
        return;
      }
      const open = await this.questions.listOpenForNeedsYouItem(props.item.id);
      this.liveEvents.publish({
        type: 'needs-you.opened',
        audience,
        data: z.json().parse({
          ...props.item,
          asks: open.map((question) => NeedsYouItemAsks.of(question)),
        }),
      });
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a committed agent question: ${String(error)}`,
      );
    }
  }
}
