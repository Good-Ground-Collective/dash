import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';

/** What taking in an agent's question did: stored it and linked it to the Needs you item that asks the person (`null` when the session can't open one) and any lost-session item it resolved to make room for it, found it already stored, or found its id held by another principal's question. */
export type AgentQuestionIntakeResult =
  | {
      kind: 'recorded';
      question: AgentQuestionRecord;
      item: AgentNeedsYouItem | null;
      resolved: AgentNeedsYouItem[];
    }
  | { kind: 'existing'; question: AgentQuestionRecord }
  | { kind: 'held_by_other_principal' };
