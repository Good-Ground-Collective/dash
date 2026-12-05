import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';

/** What an agent's report that a question ended did: closed it, found it already closed, or found no such question of the principal's. `item` is the Needs you item the close resolved, `null` when the question had none or another open question still holds it. */
export type AgentQuestionClosingResult =
  | {
      kind: 'closed';
      question: AgentQuestionRecord;
      item: AgentNeedsYouItem | null;
    }
  | { kind: 'already_closed' }
  | { kind: 'not_found' };
