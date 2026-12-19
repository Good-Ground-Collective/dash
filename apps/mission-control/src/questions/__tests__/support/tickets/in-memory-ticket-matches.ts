import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { AgentQuestionTicketMatch } from '#src/questions/contracts/agent-question-ticket-match.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

/** The in-memory form of finding an owner's open questions for tickets, with the same rules as the Postgres repository. */
export class InMemoryTicketMatches {
  /** The owner's open questions that sit on a Needs you item and name one of `refs`, newest first. */
  static openFor(props: {
    questions: Iterable<AgentQuestionRecord>;
    reporters: ReadonlyMap<string, { ownerUserId: string; name: string }>;
    ownerUserId: string;
    refs: ReadonlySet<string>;
  }): AgentQuestionTicketMatch[] {
    const candidates = [...props.questions]
      .filter(
        (question) =>
          question.status === 'open' && question.needsYouItemId !== null,
      )
      .toSorted(
        (left, right) =>
          right.openedAt.getTime() - left.openedAt.getTime() ||
          right.id.localeCompare(left.id),
      )
      .flatMap((question) => {
        const reporter = props.reporters.get(question.principalId);
        return reporter?.ownerUserId === props.ownerUserId
          ? [
              {
                question,
                reporterName: reporter.name,
                ticket: question.message.payload.links?.ticket ?? null,
              },
            ]
          : [];
      });

    return TicketRef.matching(candidates, props.refs).map(
      ({ question, ref, reporterName }) => ({ question, ref, reporterName }),
    );
  }
}
