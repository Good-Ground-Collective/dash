import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';

/** An open question that is about one of the tickets asked for, with the ticket it matched by and the name of the account that asked it. */
export interface AgentQuestionTicketMatch {
  question: AgentQuestionRecord;
  ref: string;
  reporterName: string;
}
