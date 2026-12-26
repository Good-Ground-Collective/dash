import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { AgentQuestionTicketMatch } from '#src/questions/contracts/agent-question-ticket-match.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

/** The in-memory form of finding a workspace's open questions for tickets, with the same rules as the Postgres repository. */
export class InMemoryTicketMatches {
  /** The workspace's open questions that sit on a Needs you item and name one of `refs`, newest first. */
  static openFor(props: {
    questions: Iterable<AgentQuestionRecord>;
    reporters: ReadonlyMap<string, { workspaceId: string; name: string }>;
    workspaceId: string;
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
        return reporter?.workspaceId === props.workspaceId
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

  /** The ids among `questionIds` of the workspace's open questions that sit on a Needs you item. */
  static openAmong(props: {
    questions: ReadonlyMap<string, AgentQuestionRecord>;
    reporters: ReadonlyMap<string, { workspaceId: string }>;
    workspaceId: string;
    questionIds: readonly string[];
  }): Set<string> {
    return new Set(
      props.questionIds.filter((id) => {
        const question = props.questions.get(id);
        return (
          question?.status === 'open' &&
          question.needsYouItemId !== null &&
          props.reporters.get(question.principalId)?.workspaceId ===
            props.workspaceId
        );
      }),
    );
  }
}
