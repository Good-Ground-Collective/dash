import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { MarkDeliveredResult } from '#src/questions/contracts/agent-question-results.ts';
import { agentQuestionClaimLimit } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/** Handing a principal its answers over in-memory records. */
export class InMemoryQuestionDelivery {
  static claim(props: {
    stored: ReadonlyMap<string, AgentQuestionRecord>;
    principalId: string;
  }): AgentQuestionRecord[] {
    return [...props.stored.values()]
      .filter(
        (question) =>
          question.principalId === props.principalId &&
          question.status === 'answered' &&
          question.answeredIn === 'dash',
      )
      .sort(
        (left, right) =>
          (left.answeredAt?.getTime() ?? 0) -
            (right.answeredAt?.getTime() ?? 0) ||
          left.id.localeCompare(right.id),
      )
      .slice(0, agentQuestionClaimLimit);
  }

  static markDelivered(props: {
    stored: Map<string, AgentQuestionRecord>;
    principalId: string;
    ids: readonly string[];
  }): MarkDeliveredResult {
    const delivered: AgentQuestionRecord[] = [];
    const ignoredIds: string[] = [];
    for (const id of props.ids) {
      const question = props.stored.get(id);
      if (
        question?.principalId !== props.principalId ||
        question.status !== 'answered' ||
        question.answeredIn !== 'dash'
      ) {
        ignoredIds.push(id);
        continue;
      }

      const now = new Date();
      const changed = {
        ...question,
        status: 'delivered' as const,
        deliveredAt: now,
        closedAt: now,
      };
      props.stored.set(id, changed);
      delivered.push(changed);
    }
    return { delivered, ignoredIds };
  }
}
