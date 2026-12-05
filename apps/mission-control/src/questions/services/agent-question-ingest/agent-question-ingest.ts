import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-items/needs-you-item-asks.ts';
import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type {
  MailboxItem,
  MailboxQuestion,
  MailboxResult,
} from '#src/questions/contracts/mailbox-batch.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { AgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';

const publishingAgentQuestionIngestPropsSchema = z.object({
  intake: z.custom<AgentQuestionIntakeRepository>(),
  questions:
    z.custom<Pick<AgentQuestionRepository, 'listOpenForNeedsYouItem'>>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

export interface AgentQuestionIngest {
  /** Takes in each valid question in order and answers one result per envelope. The caller check applies to the whole batch. A question already stored is a duplicate and announces nothing. */
  ingest(props: {
    caller: AgentCaller;
    reporterName: string;
    items: MailboxItem[];
  }): Promise<MailboxResult[]>;
}

/** Announces each new question as `needs-you.opened` for the item that asks the person, to the owner of the reporting account, once the question has committed. The push bridge sends one push per item, so a question that reuses the item a heartbeat opened announces that item again, now with every open question as `asks`, and is not pushed twice. */
export class PublishingAgentQuestionIngest implements AgentQuestionIngest {
  private readonly intake: AgentQuestionIntakeRepository;
  private readonly questions: Pick<
    AgentQuestionRepository,
    'listOpenForNeedsYouItem'
  >;
  private readonly liveEvents: LiveEvents;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof publishingAgentQuestionIngestPropsSchema>) {
    const parsed = publishingAgentQuestionIngestPropsSchema.parse(props);
    this.intake = parsed.intake;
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
        item.valid
          ? await this.store({
              principalId: props.caller.principalId,
              message: item.message,
            })
          : { outcome: 'invalid', reason: item.reason, issues: item.issues },
      );
    }
    return results;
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

    if (taken.item !== null) {
      await this.announce({
        principalId: props.principalId,
        item: taken.item,
      });
    }
    return { outcome: 'created', questionId: taken.question.id };
  }

  private async announce(props: {
    principalId: string;
    item: AgentNeedsYouItem;
  }): Promise<void> {
    try {
      const principal = await this.principals.find({ id: props.principalId });
      if (principal?.ownerUserId == null) {
        return;
      }
      const open = await this.questions.listOpenForNeedsYouItem(props.item.id);
      this.liveEvents.publish({
        type: 'needs-you.opened',
        audience: { kind: 'person', userId: principal.ownerUserId },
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
