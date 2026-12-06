import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';

/** What releasing a held question did: linked it to the Needs you item that asks the person (`null` when the session can't open one) and any lost-session item that gave way, or found nothing held to release. */
export type AgentQuestionReleaseResult =
  | {
      kind: 'released';
      question: AgentQuestionRecord;
      item: AgentNeedsYouItem | null;
      resolved: AgentNeedsYouItem[];
    }
  | { kind: 'not_held' };
