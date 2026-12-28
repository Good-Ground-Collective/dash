import type {
  AgentAnswer,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type {
  MarkDeliveredResult,
  QuestionTransitionResult,
  RecordQuestionResult,
} from '#src/questions/contracts/agent-question-results.ts';

/** The most answers one claim hands a forwarder. */
export const agentQuestionClaimLimit = 100;

/**
 * The most questions one session's history holds, the newest ones.
 */
export const agentQuestionSessionListLimit = 200;

export interface AgentQuestionRepository {
  /** Stores a question the principal's agent asked. Recording an id that is already stored changes nothing and answers the stored question, unless another principal holds that id. */
  record(props: {
    id: string;
    principalId: string;
    sessionId: string;
    agentId: string | null;
    needsYouItemId: string | null;
    message: AgentQuestion;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<RecordQuestionResult>;
  /** Points a stored question at the Needs you item that asks the person. Runs on `transaction` when given. */
  linkNeedsYouItem(props: {
    id: string;
    needsYouItemId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void>;
  find(id: string): Promise<AgentQuestionRecord | null>;
  /** The question, or `null` when it does not exist or the account that asked it is not of `workspaceId`. */
  findInWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<AgentQuestionRecord | null>;
  /** The open questions linked to the Needs you item, newest first, as the item's `asks` show them. */
  listOpenForNeedsYouItem(
    needsYouItemId: string,
    workspaceId: string,
  ): Promise<AgentQuestionRecord[]>;
  /** The open questions the principal's session asked, newest first. */
  listOpenForSession(props: {
    workspaceId: string;
    principalId: string;
    sessionId: string;
  }): Promise<AgentQuestionRecord[]>;
  /**
   * Every question the principal's session asked, open or not, oldest first. At most
   * `agentQuestionSessionListLimit`, the newest ones when there are more.
   */
  listForSession(props: {
    workspaceId: string;
    principalId: string;
    sessionId: string;
  }): Promise<AgentQuestionRecord[]>;
  /**
   * The question, or `null` when it does not exist or the principal did not ask it. Runs on
   * `transaction` when given, else in `workspaceId` when given.
   */
  findForPrincipal(
    id: string,
    principalId: string,
    transaction?: DatabaseExecutor | undefined,
    workspaceId?: string | undefined,
  ): Promise<AgentQuestionRecord | null>;
  /** Records a person's answer given in Dash, only while the question is open. */
  answer(
    id: string,
    answer: AgentAnswer,
    userId: string,
    workspaceId: string,
  ): Promise<QuestionTransitionResult>;
  /** Ends an open question without an answer from Dash, as the agent reported it from the terminal: answered there, or withdrawn. `answer` is the agent's own `agent.answer`, when it sent one. Closing a question that is no longer open leaves it as it is. Only these pairs type-check; an answer given in Dash goes through `answer`. */
  close(
    id: string,
    outcome: 'answered' | 'withdrawn',
    answeredIn: 'terminal',
    answer?: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult>;
  /** Turns a question withdrawn by its agent (see `AgentQuestionWithdrawal.byAgent`) into one answered in the terminal, once: the `answer` replaces the withdrawal. Any other question, whether open, cancelled, withdrawn by Dash, or already answered, is left as it is and reported as `not_open`. Runs on `transaction` when given. */
  answerWithdrawn(
    id: string,
    answer: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult>;
  /** Closes an open question Dash ended without the agent or a person: `cancelled` when its session ended, or `withdrawn` when its artifacts were refused. It was answered nowhere. */
  closeUnanswered(props: {
    id: string;
    outcome: 'cancelled' | 'withdrawn';
    workspaceId: string;
  }): Promise<QuestionTransitionResult>;
  /**
   * Cancels every open question of the principal's session, except those linked to an item in
   * `sparing`, and answers the ones it cancelled. Runs on `transaction` when given, else in
   * `workspaceId` when given.
   */
  cancelSession(
    principalId: string,
    sessionId: string,
    transaction?: DatabaseExecutor | undefined,
    sparing?: readonly string[] | undefined,
    workspaceId?: string | undefined,
  ): Promise<AgentQuestionRecord[]>;
  /** The principal's questions answered in Dash and not yet delivered, oldest first and at most `agentQuestionClaimLimit`. It changes nothing, so a question not acknowledged comes back on the next claim. */
  claimAnswered(
    principalId: string,
    workspaceId: string,
  ): Promise<AgentQuestionRecord[]>;
  /** Marks the principal's answered questions among `ids` as delivered. Ids that are not the principal's, or not answered, are reported as ignored. */
  markDelivered(
    principalId: string,
    ids: readonly string[],
    workspaceId: string,
  ): Promise<MarkDeliveredResult>;
}
