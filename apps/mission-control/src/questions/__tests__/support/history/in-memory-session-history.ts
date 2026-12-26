import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import { agentQuestionSessionListLimit } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/**
 * What the fake question store answers for a session's questions, as the database does.
 */
export class InMemorySessionHistory {
  static openQuestions(props: {
    stored: Iterable<AgentQuestionRecord>;
    principalId: string;
    sessionId: string;
  }): AgentQuestionRecord[] {
    return [...props.stored]
      .filter(
        (question) =>
          question.principalId === props.principalId &&
          question.sessionId === props.sessionId &&
          question.status === 'open',
      )
      .reverse()
      .toSorted((a, b) => b.openedAt.getTime() - a.openedAt.getTime());
  }

  static allQuestions(props: {
    stored: Iterable<AgentQuestionRecord>;
    principalId: string;
    sessionId: string;
  }): AgentQuestionRecord[] {
    return [...props.stored]
      .filter(
        (question) =>
          question.principalId === props.principalId &&
          question.sessionId === props.sessionId,
      )
      .toSorted((a, b) => a.openedAt.getTime() - b.openedAt.getTime())
      .slice(-agentQuestionSessionListLimit);
  }
}
