import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type {
  QuestionTransitionResult,
  RecordQuestionResult,
} from '#src/questions/contracts/agent-question-results.ts';
import { AgentQuestionLookup } from '#src/questions/repositories/agent-questions/agent-question-lookup.ts';
import type {
  AgentQuestionRepository,
  AgentQuestionScope,
} from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/drizzle-agent-question-repository.ts';

type Recording = Parameters<AgentQuestionRepository['record']>[0];

/** The question repository as tests use it: a call that names no scope needs none. */
export interface TestAgentQuestions extends AgentQuestionRepository {
  /** The question with this id, whichever workspace holds it. */
  find(id: string): Promise<AgentQuestionRecord | null>;
  record(
    props: Omit<Recording, 'transaction'> & {
      transaction?: DatabaseExecutor | undefined;
    },
  ): Promise<RecordQuestionResult>;
  findForPrincipal(
    id: string,
    principalId: string,
    scope?: AgentQuestionScope,
  ): Promise<AgentQuestionRecord | null>;
  close(
    id: string,
    outcome: 'answered' | 'withdrawn',
    answeredIn: 'terminal',
    answer?: AgentAnswer,
    transaction?: DatabaseExecutor,
  ): Promise<QuestionTransitionResult>;
  answerWithdrawn(
    id: string,
    answer: AgentAnswer,
    transaction?: DatabaseExecutor,
  ): Promise<QuestionTransitionResult>;
  cancelSession(
    principalId: string,
    sessionId: string,
    scope?: AgentQuestionScope,
    sparing?: readonly string[],
  ): Promise<AgentQuestionRecord[]>;
}

const ownerAgentQuestionsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The Postgres repository, running as the tables' owner whatever a call gives no scope for. */
export class OwnerAgentQuestions
  extends DrizzleAgentQuestionRepository
  implements TestAgentQuestions
{
  private readonly owner: DatabaseExecutor;

  constructor(props: z.input<typeof ownerAgentQuestionsPropsSchema>) {
    const parsed = ownerAgentQuestionsPropsSchema.parse(props);
    super(parsed);
    this.owner = parsed.database.system;
  }

  find(id: string): Promise<AgentQuestionRecord | null> {
    return AgentQuestionLookup.byId(this.owner, id);
  }

  override record(
    props: Omit<Recording, 'transaction'> & {
      transaction?: DatabaseExecutor | undefined;
    },
  ): Promise<RecordQuestionResult> {
    return super.record({
      ...props,
      transaction: props.transaction ?? this.owner,
    });
  }

  override findForPrincipal(
    id: string,
    principalId: string,
    scope: AgentQuestionScope = { transaction: this.owner },
  ): Promise<AgentQuestionRecord | null> {
    return super.findForPrincipal(id, principalId, scope);
  }

  override close(
    id: string,
    outcome: 'answered' | 'withdrawn',
    answeredIn: 'terminal',
    answer?: AgentAnswer,
    transaction: DatabaseExecutor = this.owner,
  ): Promise<QuestionTransitionResult> {
    return super.close(id, outcome, answeredIn, answer, transaction);
  }

  override answerWithdrawn(
    id: string,
    answer: AgentAnswer,
    transaction: DatabaseExecutor = this.owner,
  ): Promise<QuestionTransitionResult> {
    return super.answerWithdrawn(id, answer, transaction);
  }

  override cancelSession(
    principalId: string,
    sessionId: string,
    scope: AgentQuestionScope = { transaction: this.owner },
    sparing?: readonly string[],
  ): Promise<AgentQuestionRecord[]> {
    return super.cancelSession(principalId, sessionId, scope, sparing);
  }
}
